'use client';
// Almacén local (IndexedDB) del flujo del operador.
// Permite leer y escribir sin conexión; las escrituras pendientes se
// sincronizan automáticamente cuando vuelve la red.
//
// Esquema de claves en el store `pa_kv`:
//   programas                         -> lista de programas (servidor + locales)
//   cal:<programa_id>                 -> datos generales del calibrado
//   configs:<programa_id>             -> configuraciones de pesómetro (+ muestreos)
//   masters:lineas|formatos|controladores
//   masters:pesometros:<linea_id>
//   alias:programa:<id_local>         -> id del servidor
//   alias:config:<id_local>           -> id del servidor
//   seq                               -> secuencia de ids locales (negativos)
//   lastSyncError                     -> último error de sincronización

const DB_NAME = 'pa_offline';
const DB_VER = 1;
const KV = 'pa_kv';
const OUT = 'pa_outbox';

let dbp = null;

function reqP(req) {
  return new Promise((ok, err) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => err(req.error);
  });
}

function txDone(t) {
  return new Promise((ok, err) => {
    t.oncomplete = ok;
    t.onerror = () => err(t.error);
    t.onabort = () => err(t.error);
  });
}

function openDB() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB no disponible'));
  if (!dbp) {
    dbp = new Promise((ok, err) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV, { keyPath: 'k' });
        if (!db.objectStoreNames.contains(OUT)) db.createObjectStore(OUT, { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        ok(db);
      };
      req.onerror = () => { dbp = null; err(req.error); };
      req.onblocked = () => { dbp = null; err(new Error('Cierre otras pestañas de la app para actualizar el almacenamiento local.')); };
    });
  }
  return dbp;
}

async function kvGet(k) {
  const db = await openDB();
  const v = await reqP(db.transaction(KV, 'readonly').objectStore(KV).get(k));
  return v ? v.v : undefined;
}

async function kvSet(k, v) {
  const db = await openDB();
  const t = db.transaction(KV, 'readwrite');
  t.objectStore(KV).put({ k, v });
  await txDone(t);
  return v;
}

async function kvDel(k) {
  const db = await openDB();
  const t = db.transaction(KV, 'readwrite');
  t.objectStore(KV).delete(k);
  await txDone(t);
}

async function outboxAll() {
  const db = await openDB();
  return reqP(db.transaction(OUT, 'readonly').objectStore(OUT).getAll());
}
async function outboxAdd(op) {
  const db = await openDB();
  const t = db.transaction(OUT, 'readwrite');
  const id = await reqP(t.objectStore(OUT).add({ ...op, ts: Date.now(), tries: 0 }));
  await txDone(t);
  // Pide al navegador que reintente en segundo plano cuando haya red.
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((r) => r.sync && r.sync.register('pa-sync')).catch(() => {});
    }
  } catch {}
  return id;
}
async function outboxPut(op) {
  const db = await openDB();
  const t = db.transaction(OUT, 'readwrite');
  t.objectStore(OUT).put(op);
  await txDone(t);
}
async function outboxDelete(id) {
  const db = await openDB();
  const t = db.transaction(OUT, 'readwrite');
  t.objectStore(OUT).delete(id);
  await txDone(t);
}

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine;

async function http(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'Error ' + res.status);
    e.status = res.status;
    throw e;
  }
  return data;
}

const networkError = (e) => !e || !e.status;

/* ---------------- eventos de sincronización ---------------- */

const listeners = new Set();
export function onSync(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function emit(extra = {}) {
  const detail = { ...extra };
  listeners.forEach((cb) => { try { cb(detail); } catch {} });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pa-sync', { detail }));
}

export async function pendingCount() {
  try { return (await outboxAll()).length; } catch { return 0; }
}

/* ---------------- ids locales y alias ---------------- */

async function nextLocalId() {
  const n = (await kvGet('seq')) || 0;
  const next = n + 1;
  await kvSet('seq', next);
  return -next;
}

const aliasKey = (type, id) => `alias:${type}:${id}`;

async function resolveAlias(type, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n >= 0) return n;
  const v = await kvGet(aliasKey(type, n));
  return v || n;
}

/* ---------------- utilidades de datos ---------------- */

const fechaKey = (p) => `${String(p.fecha).slice(0, 10)}|${p.turno}|${Number(p.linea_id)}|${Number(p.formato_id)}`;

function sortProgramas(list) {
  return [...list].sort((a, b) => {
    const fa = String(a.fecha).slice(0, 10), fb = String(b.fecha).slice(0, 10);
    if (fa !== fb) return fa < fb ? 1 : -1;
    return String(a.turno) < String(b.turno) ? -1 : 1;
  });
}

async function enrichPrograma(row) {
  const lineas = (await kvGet('masters:lineas')) || [];
  const formatos = (await kvGet('masters:formatos')) || [];
  const l = lineas.find((x) => Number(x.id) === Number(row.linea_id));
  const f = formatos.find((x) => Number(x.id) === Number(row.formato_id));
  return { ...row, linea: row.linea || l?.codigo || '', linea_nombre: row.linea_nombre || l?.nombre || '', formato: row.formato || f?.nombre || '' };
}

async function upsertPrograma(row, replaceId = null) {
  const list = (await kvGet('programas')) || [];
  const idx = list.findIndex((p) => (replaceId != null && Number(p.id) === Number(replaceId)) || Number(p.id) === Number(row.id));
  if (idx >= 0) list[idx] = { ...list[idx], ...row };
  else list.push(row);
  await kvSet('programas', sortProgramas(list));
}

async function removePrograma(id) {
  const list = (await kvGet('programas')) || [];
  await kvSet('programas', list.filter((p) => Number(p.id) !== Number(id)));
}

/* ---------------- maestros ---------------- */

const masterKey = (name) => 'masters:' + name;

export async function getMasters(name) {
  const key = masterKey(name);
  const cached = (await kvGet(key)) || [];
  if (isOnline()) {
    try {
      const data = await http('/api/masters/' + name);
      await kvSet(key, data);
      return data;
    } catch (e) {
      if (e.status === 401) throw e;
    }
  }
  return cached;
}

export async function getPesometros(lineaId) {
  const key = masterKey('pesometros:' + lineaId);
  const cached = (await kvGet(key)) || [];
  if (isOnline()) {
    try {
      const data = await http('/api/masters/pesometros?linea_id=' + lineaId);
      await kvSet(key, data);
      return data;
    } catch (e) {
      if (e.status === 401) throw e;
    }
  }
  return cached;
}

// Precalienta maestros para poder trabajar sin conexión.
export async function warmMasters() {
  if (!isOnline()) return;
  try {
    const [lineas, formatos, controladores] = await Promise.all([
      getMasters('lineas'), getMasters('formatos'), getMasters('controladores'),
    ]);
    await Promise.allSettled(lineas.map((l) => getPesometros(l.id)));
    return { lineas, formatos, controladores };
  } catch { /* sesión expirada: la página mostrará el error */ }
}

/* ---------------- programas ---------------- */

export async function listProgramas() {
  const cached = (await kvGet('programas')) || [];
  if (isOnline()) {
    try {
      const server = await http('/api/programas');
      const locals = cached.filter((p) => Number(p.id) < 0);
      const serverKeys = new Set(server.map(fechaKey));
      const merged = [...server, ...locals.filter((p) => !serverKeys.has(fechaKey(p)))];
      const enriched = await Promise.all(merged.map(enrichPrograma));
      await kvSet('programas', sortProgramas(enriched));
    } catch (e) {
      if (e.status === 401) throw e;
    }
  }
  return sortProgramas((await kvGet('programas')) || []);
}

export async function createPrograma(data) {
  const cached = (await kvGet('programas')) || [];
  const existing = cached.find((p) => fechaKey(p) === fechaKey({ ...data, fecha: data.fecha }));
  if (existing) return existing;

  if (isOnline()) {
    try {
      const row = await http('/api/programas', { method: 'POST', body: data });
      const enriched = await enrichPrograma(row);
      await upsertPrograma(enriched);
      return enriched;
    } catch (e) {
      if (!networkError(e)) throw e;
    }
  }

  const id = await nextLocalId();
  const row = await enrichPrograma({ id, ...data, linea_id: Number(data.linea_id), formato_id: Number(data.formato_id), created_by: 'pendiente', _local: true });
  await upsertPrograma(row);
  await outboxAdd({ kind: 'programa', programaId: id, data });
  emit();
  syncNow().catch(() => {});
  return row;
}

export async function openPrograma(id) {
  const pid = await resolveAlias('programa', id);
  let list = (await kvGet('programas')) || [];
  let programa = list.find((p) => Number(p.id) === pid);
  if (!programa && isOnline()) {
    await listProgramas();
    list = (await kvGet('programas')) || [];
    programa = list.find((p) => Number(p.id) === pid);
  }
  if (!programa) throw new Error('Programa no disponible sin conexión.');

  let fetched = false;
  if (isOnline() && pid > 0) {
    try {
      const d = await http('/api/calibraciones?programa_id=' + pid);
      fetched = true;
      if (d.programa) {
        await upsertPrograma(await enrichPrograma({ ...programa, ...d.programa }));
        programa = { ...programa, ...d.programa };
      }
      await kvSet('cal:' + pid, d.calibracion || null);
      await kvSet('masters:pesometros:' + programa.linea_id, d.pesometros || []);
      const prev = (await kvGet('configs:' + pid)) || [];
      const byId = new Map(prev.map((c) => [String(c.id ?? c.config_id), c]));
      const merged = (d.configs || []).map((s) => {
        const p = byId.get(String(s.id ?? s.config_id)) || {};
        return {
          ...p, ...s,
          id: s.id ?? s.config_id,
          config_id: s.config_id ?? s.id,
          ultimo_muestreo: p.ultimo_muestreo ?? null,
        };
      });
      // Un local ya sincronizado no debe duplicarse: el servidor devuelve una
      // configuración del mismo pesómetro y tipo.
      const locales = prev.filter((c) => Number(c.id) < 0
        && !(d.configs || []).some((s) => Number(s.pesometro_id) === Number(c.pesometro_id) && s.tipo === c.tipo));
      await kvSet('configs:' + pid, [...merged, ...locales]);
    } catch (e) {
      if (e.status === 401) throw e;
    }
  }

  const cal = fetched ? await kvGet('cal:' + pid) : ((await kvGet('cal:' + pid)) ?? null);
  const configs = (await kvGet('configs:' + pid)) || [];
  const pesometros = (await kvGet('masters:pesometros:' + programa.linea_id)) || [];
  return { programa, calibracion: cal || null, pesometros, configs };
}

// Descarga en segundo plano las rondas de cada pesómetro para dejarlas
// disponibles sin conexión.
export async function warmPrograma(id) {
  if (!isOnline()) return;
  try {
    const pid = await resolveAlias('programa', id);
    if (pid <= 0) return;
    const ctx = await openPrograma(pid);
    if (!ctx.calibracion) return;
    await Promise.allSettled(ctx.pesometros.map((p) => getConfigs(pid, p.id)));
  } catch {}
}

/* ---------------- datos generales (calibración) ---------------- */

export async function saveCalibracion(programaId, data) {
  const pid = await resolveAlias('programa', programaId);
  if (isOnline() && pid > 0) {
    try {
      const row = await http('/api/calibraciones', { method: 'POST', body: { programa_id: pid, ...data } });
      await kvSet('cal:' + pid, row);
      return row;
    } catch (e) {
      if (!networkError(e)) throw e;
    }
  }
  const row = { programa_id: pid, ...data, _local: true };
  await kvSet('cal:' + pid, row);
  await outboxAdd({ kind: 'calibracion', programaId: pid, data });
  emit();
  syncNow().catch(() => {});
  return row;
}

/* ---------------- configuraciones y muestreos ---------------- */

async function localConfigs(programaId) {
  return (await kvGet('configs:' + programaId)) || [];
}

async function saveLocales(programaId, configs) {
  await kvSet('configs:' + programaId, configs);
}

export async function getConfigs(programaId, pesometroId) {
  const pid = await resolveAlias('programa', programaId);
  const all = await localConfigs(pid);
  if (isOnline() && pid > 0) {
    const cal = await kvGet('cal:' + pid);
    if (cal?.id) {
      try {
        const d = await http(`/api/configs/${cal.id}?pesometro_id=${pesometroId}`);
        const server = (d.configs || []).map((c) => ({ ...c, id: c.id ?? c.config_id, config_id: c.config_id ?? c.id }));
        const prev = all.filter((c) => Number(c.pesometro_id) !== Number(pesometroId));
        const dirty = all.filter((c) => Number(c.pesometro_id) === Number(pesometroId)
          && Number(c.id) < 0 && !server.some((s) => s.tipo === c.tipo));
        const merged = [...prev, ...server, ...dirty];
        await saveLocales(pid, merged);
        return { configs: [...server, ...dirty], muestreos: d.muestreos || [] };
      } catch (e) {
        if (e.status === 401) throw e;
      }
    }
  }
  return { configs: all.filter((c) => Number(c.pesometro_id) === Number(pesometroId)), muestreos: [] };
}

export async function createConfig(programaId, pesometroId, data) {
  const pid = await resolveAlias('programa', programaId);
  const all = await localConfigs(pid);
  const prev = all.filter((c) => Number(c.pesometro_id) === Number(pesometroId));
  const init = prev.find((c) => c.tipo === 'inicial');
  const corr = prev.find((c) => c.tipo === 'correccion');
  if (corr && corr.confirmado)
    throw new Error('Este pesómetro ya está confirmado (1 inicial + 1 corrección). No se admite más configuraciones.');
  const tipo = !init ? 'inicial' : 'correccion';

  if (isOnline() && pid > 0) {
    const cal = await kvGet('cal:' + pid);
    if (cal?.id) {
      try {
        const row = await http(`/api/configs/${cal.id}`, { method: 'POST', body: { pesometro_id: pesometroId, ...data } });
        const rest = all.filter((c) => !(Number(c.pesometro_id) === Number(pesometroId) && c.tipo === row.tipo));
        await saveLocales(pid, [...rest, row]);
        return row;
      } catch (e) {
        if (!networkError(e)) throw e;
      }
    }
  }

  const localId = await nextLocalId();
  const cal = await kvGet('cal:' + pid);
  const row = {
    id: localId, config_id: localId, calibracion_id: cal?.id || null,
    pesometro_id: Number(pesometroId), tipo, ...data,
    confirmado: false, n_muestreos: 0, ultimo_muestreo: null, _local: true,
  };
  // Misma regla del servidor: una corrección no confirmada se reemplaza.
  const rest = all.filter((c) => !(Number(c.pesometro_id) === Number(pesometroId) && c.tipo === 'correccion'));
  await saveLocales(pid, [...rest, row]);
  await outboxAdd({ kind: 'config', programaId: pid, pesometroId: Number(pesometroId), configId: localId, data });
  emit();
  syncNow().catch(() => {});
  return row;
}

export async function saveMuestreo(programaId, config, valores) {
  const pid = await resolveAlias('programa', programaId);
  const cid = await resolveAlias('config', config.id);
  const all = await localConfigs(pid);
  const idx = all.findIndex((c) => Number(c.id) === Number(config.id) || Number(c.id) === Number(cid));
  const nums = valores.map((v) => (v === '' || v == null ? null : v));
  const n = nums.filter((v) => v != null && v !== '').length;
  const base = idx >= 0 ? all[idx] : config;
  const updated = { ...base, id: cid, config_id: cid, n_muestreos: n > 0 ? 1 : 0, ultimo_muestreo: nums };

  if (isOnline() && pid > 0 && cid > 0) {
    const cal = await kvGet('cal:' + pid);
    if (cal?.id) {
      try {
        await http(`/api/configs/${cal.id}/muestreo?config_id=${cid}`, { method: 'POST', body: { valores } });
        if (idx >= 0) all[idx] = updated; else all.push(updated);
        await saveLocales(pid, all);
        return updated;
      } catch (e) {
        if (!networkError(e)) throw e;
      }
    }
  }

  if (idx >= 0) all[idx] = updated; else all.push(updated);
  await saveLocales(pid, all);
  await outboxAdd({ kind: 'muestreo', programaId: pid, configId: config.id, valores });
  emit();
  syncNow().catch(() => {});
  return updated;
}

export async function confirmConfig(programaId, config) {
  const pid = await resolveAlias('programa', programaId);
  const cid = await resolveAlias('config', config.id);
  const all = await localConfigs(pid);
  const idx = all.findIndex((c) => Number(c.id) === Number(config.id) || Number(c.id) === Number(cid));

  if (isOnline() && pid > 0 && cid > 0) {
    const cal = await kvGet('cal:' + pid);
    if (cal?.id) {
      try {
        await http(`/api/configs/${cal.id}/confirm?config_id=${cid}`, { method: 'POST' });
        if (idx >= 0) { all[idx] = { ...all[idx], confirmado: true }; await saveLocales(pid, all); }
        return { ok: true };
      } catch (e) {
        if (!networkError(e)) throw e;
      }
    }
  }

  if (idx >= 0) { all[idx] = { ...all[idx], confirmado: true }; await saveLocales(pid, all); }
  await outboxAdd({ kind: 'confirm', programaId: pid, configId: config.id });
  emit();
  syncNow().catch(() => {});
  return { ok: true };
}

/* ---------------- sincronización ---------------- */

let syncing = null;

async function renamePrograma(negId, posId, serverRow) {
  await kvSet(aliasKey('programa', negId), posId);
  const list = (await kvGet('programas')) || [];
  const idx = list.findIndex((p) => Number(p.id) === Number(negId));
  if (idx >= 0) {
    const merged = await enrichPrograma({ ...list[idx], ...serverRow, id: posId });
    delete merged._local;
    list[idx] = merged;
    await kvSet('programas', sortProgramas(list));
  }
  const cal = await kvGet('cal:' + negId);
  if (cal !== undefined) { await kvSet('cal:' + posId, { ...cal, programa_id: posId }); await kvDel('cal:' + negId); }
  const configs = await kvGet('configs:' + negId);
  if (configs !== undefined) { await kvSet('configs:' + posId, configs); await kvDel('configs:' + negId); }
  const ops = await outboxAll();
  for (const op of ops) {
    if (Number(op.programaId) === Number(negId)) await outboxPut({ ...op, programaId: posId });
  }
}

async function renameConfig(negId, posId, serverRow) {
  await kvSet(aliasKey('config', negId), posId);
  const ops = await outboxAll();
  for (const op of ops) {
    if (Number(op.configId) === Number(negId)) await outboxPut({ ...op, configId: posId });
  }
  const list = (await kvGet('programas')) || [];
  for (const p of list) {
    const configs = await kvGet('configs:' + p.id);
    if (!configs) continue;
    let changed = false;
    const next = configs.map((c) => {
      if (Number(c.id) !== Number(negId)) return c;
      changed = true;
      return { ...c, ...serverRow, id: posId, config_id: posId, ultimo_muestreo: c.ultimo_muestreo ?? null, _local: false };
    });
    if (changed) await kvSet('configs:' + p.id, next);
  }
}

async function processOp(op) {
  if (op.kind === 'programa') {
    const neg = Number(op.programaId);
    const row = await http('/api/programas', { method: 'POST', body: op.data });
    if (Number(row.id) !== neg) await renamePrograma(neg, Number(row.id), row);
    return;
  }
  if (op.kind === 'calibracion') {
    const pid = await resolveAlias('programa', op.programaId);
    if (pid <= 0) throw { status: 409, message: 'Programa pendiente' };
    const row = await http('/api/calibraciones', { method: 'POST', body: { programa_id: pid, ...op.data } });
    await kvSet('cal:' + pid, row);
    return;
  }
  if (op.kind === 'config') {
    const pid = await resolveAlias('programa', op.programaId);
    const cal = await kvGet('cal:' + pid);
    if (pid <= 0 || !cal?.id) throw { status: 409, message: 'Calibración pendiente' };
    const row = await http(`/api/configs/${cal.id}`, { method: 'POST', body: { pesometro_id: op.pesometroId, ...op.data } });
    if (Number(row.id) !== Number(op.configId)) await renameConfig(Number(op.configId), Number(row.id), row);
    return;
  }
  if (op.kind === 'muestreo') {
    const pid = await resolveAlias('programa', op.programaId);
    const cid = await resolveAlias('config', op.configId);
    const cal = await kvGet('cal:' + pid);
    if (pid <= 0 || cid <= 0 || !cal?.id) throw { status: 409, message: 'Configuración pendiente' };
    const row = await http(`/api/configs/${cal.id}/muestreo?config_id=${cid}`, { method: 'POST', body: { valores: op.valores } });
    const all = await localConfigs(pid);
    const idx = all.findIndex((c) => Number(c.id) === Number(cid));
    if (idx >= 0) {
      const vals = op.valores.map((v) => (v === '' || v == null ? null : v));
      all[idx] = { ...all[idx], n_muestreos: vals.some((v) => v != null) ? 1 : 0, ultimo_muestreo: vals };
      await saveLocales(pid, all);
    }
    return;
  }
  if (op.kind === 'confirm') {
    const pid = await resolveAlias('programa', op.programaId);
    const cid = await resolveAlias('config', op.configId);
    const cal = await kvGet('cal:' + pid);
    if (pid <= 0 || cid <= 0 || !cal?.id) throw { status: 409, message: 'Configuración pendiente' };
    await http(`/api/configs/${cal.id}/confirm?config_id=${cid}`, { method: 'POST' });
    const all = await localConfigs(pid);
    const idx = all.findIndex((c) => Number(c.id) === Number(cid));
    if (idx >= 0) { all[idx] = { ...all[idx], confirmado: true }; await saveLocales(pid, all); }
    return;
  }
}

export async function syncNow() {
  if (syncing) return syncing;
  syncing = (async () => {
    let processed = 0;
    if (!isOnline()) {
      const pending = await pendingCount();
      emit({ pending, processed: false });
      return { pending, processed: false };
    }
    for (;;) {
      const ops = await outboxAll();
      if (!ops.length) break;
      const op = ops[0];
      try {
        await processOp(op);
        await outboxDelete(op.id);
        processed++;
        emit({ pending: await pendingCount(), processed: true });
      } catch (e) {
        const status = e?.status;
        if (status === 409 || status === 401) break; // depende de otra operación / sesión: reintentar luego
        if (status >= 400 && status < 500) {
          // error de validación: no tiene sentido reintentar; se registra y descarta
          await kvSet('lastSyncError', { ts: Date.now(), message: e.message || 'Error de sincronización', kind: op.kind });
          await outboxDelete(op.id);
          emit({ pending: await pendingCount(), error: e.message, processed: false });
          continue;
        }
        break; // sin red o error del servidor: reintentar después
      }
    }
    const pending = await pendingCount();
    emit({ pending, processed: processed > 0 });
    return { pending, processed: processed > 0 };
  })();
  try { return await syncing; } finally { syncing = null; }
}

export async function lastSyncError() {
  return kvGet('lastSyncError');
}

export async function clearSyncError() {
  await kvDel('lastSyncError');
}
