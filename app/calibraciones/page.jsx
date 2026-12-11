'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { today, rangeClass } from '../../lib/client';
import {
  createPrograma, openPrograma, listProgramas, getMasters, getPesometros,
  saveCalibracion, getConfigs, createConfig, saveMuestreo, confirmConfig,
  syncNow, pendingCount, onSync, warmPrograma,
} from '../../lib/offline';

const STEPS = [
  { n: 1, t: 'Programa', icon: '📅' },
  { n: 2, t: 'Datos generales', icon: '📝' },
  { n: 3, t: 'Pesómetros', icon: '⚖️' },
  { n: 4, t: 'Configuración', icon: '🎛️' },
  { n: 5, t: 'Muestreo', icon: '🧪' },
];
const BLANK_CONF = { vibrado_fino: '', vibrado_rapido: '', fusion_auto: '' };
const BLANK_DG = { controlador_id: '', peso_objetivo: '', peso_min: '', peso_max: '' };
const blankMuestras = () => Array(10).fill('');

export default function Operador() {
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(1);
  const [programas, setProgramas] = useState([]);
  const [lineas, setLineas] = useState([]);
  const [formatos, setFormatos] = useState([]);
  const [controladores, setControladores] = useState([]);
  const [pf, setPf] = useState({ fecha: today(), turno: 'Turno 1', linea_id: '', formato_id: '' });
  const [ctx, setCtx] = useState(null); // {programa, calibracion, pesometros, configs}
  const [dg, setDg] = useState(BLANK_DG);
  const [selPesom, setSelPesom] = useState(null);
  const [configs, setConfigs] = useState([]);
  const [selConfig, setSelConfig] = useState(null);
  const [confOpen, setConfOpen] = useState(false);
  const [conf, setConf] = useState(BLANK_CONF);
  const [muestras, setMuestras] = useState(blankMuestras());
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncErr, setSyncErr] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  const programRef = useRef(null);
  const pesomRef = useRef(null);
  const configRef = useRef(null);
  useEffect(() => { pesomRef.current = selPesom; }, [selPesom]);
  useEffect(() => { configRef.current = selConfig; }, [selConfig]);

  const applyCtx = (c, nextStep) => {
    setCtx(c);
    programRef.current = c.programa?.id;
    const cal = c.calibracion;
    setDg(cal ? {
      controlador_id: cal.controlador_id || '',
      peso_objetivo: cal.peso_objetivo ?? '',
      peso_min: cal.peso_min ?? '',
      peso_max: cal.peso_max ?? '',
    } : BLANK_DG);
    setSelPesom(null); pesomRef.current = null;
    setSelConfig(null); configRef.current = null;
    setConfigs([]); setConfOpen(false); setConf(BLANK_CONF); setMuestras(blankMuestras());
    setStep(nextStep);
  };

  /* ---------- carga inicial ---------- */
  useEffect(() => {
    let alive = true;
    (async () => {
      setOnline(navigator.onLine);
      try {
        const [ps, ls, fs, cs, p] = await Promise.all([
          listProgramas(), getMasters('lineas'), getMasters('formatos'), getMasters('controladores'), pendingCount(),
        ]);
        if (!alive) return;
        setProgramas(ps); setLineas(ls); setFormatos(fs); setControladores(cs); setPending(p);
        // deja los pesómetros en caché para poder trabajar sin conexión
        ls.forEach((l) => getPesometros(l.id).catch(() => {}));
      } catch (e) {
        if (alive) setErr(e.message);
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => { alive = false; };
  }, []);

  /* ---------- recarga tras sincronizar ---------- */
  const reloadAfterSync = useCallback(async () => {
    if (!programRef.current) return;
    try {
      const c = await openPrograma(programRef.current);
      setCtx(c);
      programRef.current = c.programa.id;
      setProgramas(await listProgramas());
      if (pesomRef.current) {
        const d = await getConfigs(c.programa.id, pesomRef.current.id);
        setConfigs(d.configs);
        if (configRef.current) {
          const prev = configRef.current;
          const m = d.configs.find((x) => Number(x.id) === Number(prev.id)) || d.configs.find((x) => x.tipo === prev.tipo);
          if (m) { setSelConfig(m); configRef.current = m; } else { setSelConfig(null); configRef.current = null; }
        }
      }
    } catch { /* la página mantiene los datos locales */ }
  }, []);

  /* ---------- sincronización y conectividad ---------- */
  useEffect(() => {
    const timer = { id: null };
    const offSync = onSync((d) => {
      if (typeof d.pending === 'number') setPending(d.pending);
      if (d.error) setSyncErr(d.error);
      if (!d.processed) return;
      if (timer.id) clearTimeout(timer.id);
      timer.id = setTimeout(() => { reloadAfterSync(); }, 500);
    });
    const goOnline = async () => { setOnline(true); await syncNow(); reloadAfterSync(); };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const onMsg = (e) => { if (e.data && e.data.type === 'pa-sync') syncNow(); };
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', onMsg);
    // reintento periódico por si el evento "online" no se dispara
    const iv = setInterval(() => { if (navigator.onLine) syncNow().catch(() => {}); }, 60000);
    if (navigator.onLine) { syncNow().catch(() => {}); }
    return () => {
      offSync();
      if (timer.id) clearTimeout(timer.id);
      clearInterval(iv);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('message', onMsg);
    };
  }, [reloadAfterSync]);

  /* ---------- paso 1: programa ---------- */
  const abrirPrograma = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const row = await createPrograma({ ...pf, linea_id: Number(pf.linea_id), formato_id: Number(pf.formato_id) });
      const c = await openPrograma(row.id);
      applyCtx(c, 2);
      setOk('Programa listo. Complete los datos generales.');
      if (navigator.onLine) warmPrograma(c.programa.id);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const cargarPrograma = async (p) => {
    setErr(''); setOk(''); setBusy(true);
    try {
      const c = await openPrograma(p.id);
      setPf({ fecha: String(c.programa.fecha).slice(0, 10), turno: c.programa.turno, linea_id: String(c.programa.linea_id), formato_id: String(c.programa.formato_id) });
      applyCtx(c, 2);
      setOk('Programa abierto.');
      if (navigator.onLine) warmPrograma(c.programa.id);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  /* ---------- paso 2: datos generales ---------- */
  const guardarDG = async (e) => {
    e.preventDefault(); setErr(''); setOk('');
    const obj = parseFloat(dg.peso_objetivo), min = parseFloat(dg.peso_min), max = parseFloat(dg.peso_max);
    if (![obj, min, max].every((n) => Number.isFinite(n) && n > 0)) { setErr('Los pesos deben ser números positivos.'); return; }
    if (min >= max) { setErr('El peso mínimo debe ser menor al máximo.'); return; }
    setBusy(true);
    try {
      await saveCalibracion(ctx.programa.id, dg);
      const c = await openPrograma(ctx.programa.id);
      applyCtx(c, 3);
      setOk('Datos generales guardados ✓');
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  /* ---------- paso 3: pesómetros ---------- */
  const abrirPesometro = async (p) => {
    setErr(''); setOk(''); setBusy(true);
    try {
      const d = await getConfigs(ctx.programa.id, p.id);
      setSelPesom(p); pesomRef.current = p;
      setConfigs(d.configs);
      setSelConfig(null); configRef.current = null;
      setConf(BLANK_CONF);
      setMuestras(blankMuestras());
      setConfOpen(d.configs.length === 0);
      setStep(4);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const reloadConfigs = async (pesom = selPesom) => {
    if (!pesom || !ctx) return [];
    const d = await getConfigs(ctx.programa.id, pesom.id);
    setConfigs(d.configs);
    return d.configs;
  };

  /* ---------- paso 4: configuración ---------- */
  const guardarConfig = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const r = await createConfig(ctx.programa.id, selPesom.id, conf);
      setOk(`Configuración ${r.tipo === 'inicial' ? 'inicial' : 'de corrección'} guardada ✓`);
      setConfOpen(false); setConf(BLANK_CONF);
      await reloadConfigs();
      const c = await openPrograma(ctx.programa.id);
      setCtx(c);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const abrirConfig = (c) => {
    setErr(''); setOk('');
    setSelConfig(c); configRef.current = c;
    const vals = (c.ultimo_muestreo || []).map((v) => (v == null ? '' : String(v)));
    setMuestras([...vals, ...Array(Math.max(0, 10 - vals.length)).fill('')].slice(0, 10));
    setConfOpen(false);
    setStep(5);
  };

  /* ---------- paso 5: muestreo ---------- */
  const guardarMuestreo = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const saved = await saveMuestreo(ctx.programa.id, selConfig, muestras);
      setOk('Muestreos guardados ✓');
      const list = await reloadConfigs();
      const m = list.find((x) => Number(x.id) === Number(saved.id)) || list.find((x) => x.tipo === selConfig.tipo);
      if (m) { setSelConfig(m); configRef.current = m; }
      const c = await openPrograma(ctx.programa.id);
      setCtx(c);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const confirmar = async () => {
    setErr(''); setOk(''); setBusy(true);
    try {
      await confirmConfig(ctx.programa.id, selConfig);
      setOk('✅ Configuración confirmada');
      const list = await reloadConfigs();
      const m = list.find((x) => Number(x.id) === Number(selConfig.id)) || list.find((x) => x.tipo === selConfig.tipo);
      if (m) { setSelConfig(m); configRef.current = m; }
      const c = await openPrograma(ctx.programa.id);
      setCtx(c);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  /* ---------- utilidades de vista ---------- */
  const canGo = (n) => n === 1 || (n === 2 && ctx) || (n === 3 && !!ctx?.calibracion) || (n === 4 && !!selPesom) || (n === 5 && !!selConfig);
  const go = (n) => { if (canGo(n)) { setStep(n); setErr(''); setOk(''); window.scrollTo({ top: 0, behavior: 'smooth' }); } };

  const lastOf = (pid) => {
    const list = (ctx?.configs || []).filter((c) => Number(c.pesometro_id) === Number(pid));
    return list[list.length - 1];
  };
  const configsPesom = (ctx?.configs || []).filter((c) => Number(c.pesometro_id) === Number(selPesom?.id));
  const hayCorreccion = configs.some((c) => c.tipo === 'correccion');
  const bloqueado = configs.some((c) => c.tipo === 'correccion' && c.confirmado);
  const min = parseFloat(dg.peso_min), max = parseFloat(dg.peso_max);

  const validos = muestras.map((v) => parseFloat(v)).filter((n) => !isNaN(n));
  const bajos = validos.filter((n) => n < min).length;
  const altos = validos.filter((n) => n > max).length;
  const conformes = validos.filter((n) => n >= min && n <= max).length;
  const prom = validos.length ? (validos.reduce((a, b) => a + b, 0) / validos.length).toFixed(2) : '—';
  const pct = (k) => (validos.length ? Math.round((k / validos.length) * 100) : 0);

  if (!ready) return <div className="muted">Cargando…</div>;

  return (
    <div className="wz">
      <div className="wz-head">
        <h1>Calibrado · Operador</h1>
        <div className={'syncbar ' + (online ? 'on' : 'off')}>
          {!online ? <span>📴 Sin conexión · {pending} pendiente(s)</span>
            : pending > 0 ? <span>🔄 Sincronizando {pending}…</span>
            : <span>🟢 En línea · sincronizado</span>}
          {online && pending > 0 && <button type="button" className="btn-outline" style={{ padding: '2px 8px', fontSize: '.72rem' }} onClick={() => syncNow()}>Reintentar</button>}
        </div>
      </div>
      {syncErr && <div className="msg err">⚠ {syncErr}</div>}

      {/* menú de etapas */}
      <nav className="wz-steps" aria-label="Etapas">
        {STEPS.map((s) => {
          const enabled = canGo(s.n);
          const current = step === s.n;
          const done = s.n < step && enabled;
          return (
            <button key={s.n} type="button" disabled={!enabled}
              className={'wz-step' + (current ? ' current' : '') + (done ? ' done' : '')}
              onClick={() => go(s.n)}>
              <span className="wz-step-ic">{done ? '✓' : s.icon}</span>
              <span className="wz-step-t">{s.n}. {s.t}</span>
            </button>
          );
        })}
      </nav>

      {err && <div className="msg err">{err}</div>}
      {ok && <div className="msg ok">{ok}</div>}

      {/* ---------- PASO 1 ---------- */}
      {step === 1 && (
        <section className="card wz-card">
          <h2 style={{ marginTop: 0 }}>Programa de producción</h2>
          <p className="muted" style={{ marginTop: 0 }}>Elija fecha, turno, línea y formato. Si ya existe, se reabre.</p>
          <form onSubmit={abrirPrograma}>
            <div className="row">
              <div>
                <label>Fecha de producción</label>
                <input type="date" value={pf.fecha} onChange={(e) => setPf({ ...pf, fecha: e.target.value })} required />
              </div>
              <div>
                <label>Turno</label>
                <select value={pf.turno} onChange={(e) => setPf({ ...pf, turno: e.target.value })}>
                  <option>Turno 1</option>
                  <option>Turno 2</option>
                </select>
              </div>
              <div>
                <label>Línea</label>
                <select value={pf.linea_id} onChange={(e) => setPf({ ...pf, linea_id: e.target.value })} required>
                  <option value="">— seleccione —</option>
                  {lineas.map((l) => <option key={l.id} value={l.id}>{l.codigo}{l.nombre ? ' · ' + l.nombre : ''}</option>)}
                </select>
              </div>
              <div>
                <label>Formato</label>
                <select value={pf.formato_id} onChange={(e) => setPf({ ...pf, formato_id: e.target.value })} required>
                  <option value="">— seleccione —</option>
                  {formatos.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
                </select>
              </div>
            </div>
            {!online && <div className="muted" style={{ marginTop: 8 }}>Sin conexión: el programa se guardará en este dispositivo y se enviará al recuperar la red.</div>}
            <button style={{ marginTop: 14, width: '100%' }} disabled={busy}>
              {busy ? 'Abriendo…' : 'Continuar'}
            </button>
          </form>

          <h2>Programas recientes</h2>
          {programas.length === 0 && <div className="muted">Aún no hay programas disponibles en este dispositivo.</div>}
          <div className="list">
            {programas.slice(0, 12).map((p) => (
              <button key={p.id} type="button" className={'list-card' + (String(p.id) === String(programRef.current) ? ' on' : '')} onClick={() => cargarPrograma(p)} disabled={busy}>
                <span className="list-main">
                  <b>{String(p.fecha).slice(0, 10)} · {p.turno}</b>
                  <span className="muted">Línea {p.linea || '—'} · {p.formato || '—'}</span>
                </span>
                {Number(p.id) < 0 && <span className="tag bad">pendiente</span>}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ---------- PASO 2 ---------- */}
      {step === 2 && ctx && (
        <section className="card wz-card">
          <div className="wz-context">
            <span className="pill">{String(ctx.programa.fecha).slice(0, 10)} · {ctx.programa.turno}</span>
            <span className="pill">Línea {ctx.programa.linea || ctx.programa.linea_codigo || '—'}</span>
            <span className="pill">{ctx.programa.formato || '—'}</span>
            {Number(ctx.programa.id) < 0 && <span className="tag bad">sin sincronizar</span>}
          </div>
          <h2>Datos generales</h2>
          <form onSubmit={guardarDG}>
            <div className="row">
              <div>
                <label>Controlador</label>
                <select value={dg.controlador_id} onChange={(e) => setDg({ ...dg, controlador_id: e.target.value })}>
                  <option value="">— seleccione —</option>
                  {controladores.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                </select>
              </div>
              <div><label>Peso objetivo (g)</label><input type="number" inputMode="decimal" step="0.01" min="0" value={dg.peso_objetivo} onChange={(e) => setDg({ ...dg, peso_objetivo: e.target.value })} required /></div>
              <div><label>Peso mínimo (g)</label><input type="number" inputMode="decimal" step="0.01" min="0" value={dg.peso_min} onChange={(e) => setDg({ ...dg, peso_min: e.target.value })} required /></div>
              <div><label>Peso máximo (g)</label><input type="number" inputMode="decimal" step="0.01" min="0" value={dg.peso_max} onChange={(e) => setDg({ ...dg, peso_max: e.target.value })} required /></div>
            </div>
            <div className="muted" style={{ marginTop: 6 }}>Rango de referencia: [{dg.peso_min || '—'} g; {dg.peso_max || '—'} g]</div>
            <div className="wz-actions">
              <button type="button" className="btn-outline" onClick={() => go(1)}>← Atrás</button>
              <button disabled={busy}>{busy ? 'Guardando…' : 'Guardar y continuar →'}</button>
            </div>
          </form>
        </section>
      )}

      {/* ---------- PASO 3 ---------- */}
      {step === 3 && ctx && (
        <section className="card wz-card">
          <h2 style={{ marginTop: 0 }}>Pesómetros · Línea {ctx.programa.linea || ctx.programa.linea_codigo || '—'}</h2>
          <p className="muted" style={{ marginTop: 0 }}>Elija un pesómetro para configurarlo o registrar sus muestreos.</p>
          <div className="menu-list">
            {ctx.pesometros.map((p) => {
              const c = lastOf(p.id);
              const nCfg = (ctx.configs || []).filter((x) => Number(x.pesometro_id) === Number(p.id)).length;
              const t = c ? (c.tipo === 'correccion' ? 'corrección' : 'inicial') : '';
              return (
                <button key={p.id} type="button" className="menu-item" onClick={() => abrirPesometro(p)} disabled={busy}>
                  <span className="menu-item-main">
                    <b>Pesómetro {p.codigo}</b>
                    <span className="muted">
                      {c ? `${t}${c.confirmado ? ' · confirmada' : ''} · ${nCfg} config · ${c.n_muestreos > 0 ? 'con muestreo' : 'sin muestreo'}` : 'sin configurar'}
                    </span>
                  </span>
                  <span className={'dot ' + (c?.confirmado ? 'ok' : c ? 'warn' : '')} />
                  <span className="chev">›</span>
                </button>
              );
            })}
          </div>
          {ctx.pesometros.length === 0 && (
            <div className="msg err">No hay pesómetros para esta línea. {online ? 'Configúrelos en Administración.' : 'Conéctese para descargarlos.'}</div>
          )}
          <div className="wz-actions">
            <button type="button" className="btn-outline" onClick={() => go(2)}>← Datos generales</button>
            <button type="button" className="btn-outline" onClick={() => { setCtx(null); setStep(1); setOk(''); setErr(''); }}>Cambiar programa</button>
          </div>
        </section>
      )}

      {/* ---------- PASO 4 ---------- */}
      {step === 4 && ctx && selPesom && (
        <section className="card wz-card">
          <h2 style={{ marginTop: 0 }}>Pesómetro {selPesom.codigo} · configuración</h2>
          <div className="menu-list">
            {configs.map((c) => (
              <button key={c.id} type="button" className="menu-item" onClick={() => abrirConfig(c)}>
                <span className="menu-item-main">
                  <b>{c.tipo === 'inicial' ? 'Configuración inicial' : 'Corrección'}</b>
                  <span className="muted">fino {c.vibrado_fino} · rápido {c.vibrado_rapido} · fusión {c.fusion_auto}</span>
                  <span className="muted">{c.n_muestreos > 0 ? 'con muestreo' : 'sin muestreo'}{c.confirmado ? ' · ✓ confirmada' : ''}</span>
                </span>
                <span className={'dot ' + (c.confirmado ? 'ok' : 'warn')} />
                <span className="chev">›</span>
              </button>
            ))}
          </div>

          {confOpen ? (
            <form onSubmit={guardarConfig} className="wz-inner">
              <h2 style={{ marginTop: 0 }}>{hayCorreccion ? 'Actualizar corrección' : configs.length ? 'Nueva configuración (corrección)' : 'Configuración inicial'}</h2>
              <div className="row">
                {[['vibrado_fino', 'Vibrado fino'], ['vibrado_rapido', 'Vibrado rápido'], ['fusion_auto', 'Fusión automática']].map(([k, label]) => (
                  <div key={k}>
                    <label>{label}</label>
                    <input type="number" inputMode="decimal" step="0.01" min="0" value={conf[k]} onChange={(e) => setConf({ ...conf, [k]: e.target.value })} required />
                  </div>
                ))}
              </div>
              <div className="wz-actions">
                {configs.length > 0 && <button type="button" className="btn-outline" onClick={() => setConfOpen(false)}>Cancelar</button>}
                <button disabled={busy}>{busy ? 'Guardando…' : 'Guardar configuración'}</button>
              </div>
            </form>
          ) : (
            <>
              {configs.length === 0 && <div className="muted">Aún no hay configuraciones. Registre la inicial.</div>}
              {configs.length > 0 && (
                bloqueado
                  ? <div className="muted">Este pesómetro ya tiene su configuración inicial y corrección confirmadas.</div>
                  : <button type="button" className="btn-outline" style={{ width: '100%', marginTop: 10 }} onClick={() => { setConfOpen(true); setConf(BLANK_CONF); setErr(''); setOk(''); }}>
                      + {hayCorreccion ? 'Actualizar corrección' : 'Nueva configuración (corrección)'}
                    </button>
              )}
            </>
          )}

          <div className="wz-actions">
            <button type="button" className="btn-outline" onClick={() => { setStep(3); setErr(''); setOk(''); }}>← Pesómetros</button>
          </div>
        </section>
      )}

      {/* ---------- PASO 5 ---------- */}
      {step === 5 && ctx && selPesom && selConfig && (
        <section className="card wz-card">
          <div className="wz-context">
            <span className="pill">Pesómetro {selPesom.codigo}</span>
            <span className="pill">{selConfig.tipo === 'inicial' ? 'Inicial' : 'Corrección'}</span>
            <span className="pill">rango [{min || '—'} – {max || '—'} g]</span>
            {selConfig.confirmado && <span className="tag ok">confirmada</span>}
          </div>
          <h2 style={{ marginTop: 8 }}>Muestreo de clamshells (10)</h2>

          <div className="stats">
            <div className="stat"><b style={{ color: 'var(--blue)' }}>{prom}</b><span>Promedio (g)</span></div>
            <div className="stat"><b style={{ color: 'var(--red)' }}>{pct(bajos)}%</b><span>Bajos</span></div>
            <div className="stat"><b style={{ color: '#b45309' }}>{pct(altos)}%</b><span>Altos</span></div>
            <div className="stat"><b style={{ color: 'var(--green)' }}>{pct(conformes)}%</b><span>Conformes</span></div>
          </div>

          <form onSubmit={guardarMuestreo}>
            <div className="grid muestras">
              {muestras.map((v, i) => (
                <input key={i} type="number" inputMode="decimal" step="0.01" min="0"
                  className={'cell-in ' + rangeClass(v, min, max)}
                  placeholder={String(i + 1)} disabled={selConfig.confirmado}
                  value={v} onChange={(e) => { const c = [...muestras]; c[i] = e.target.value; setMuestras(c); }} />
              ))}
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              {selConfig.confirmado
                ? 'Configuración confirmada: la ronda de muestreos ya no puede modificarse.'
                : '🟩 dentro de rango · 🟥 fuera de rango · puede dejar casillas vacías · una ronda por configuración.'}
            </div>
            {!selConfig.confirmado && (
              <div className="wz-actions">
                <button type="button" className="btn-outline" onClick={() => { setStep(4); setErr(''); setOk(''); }}>← Configuración</button>
                <button disabled={busy}>{busy ? 'Guardando…' : 'Guardar muestreos'}</button>
              </div>
            )}
          </form>

          {!selConfig.confirmado && selConfig.n_muestreos > 0 && (
            <button type="button" className="btn-ok" style={{ marginTop: 10, width: '100%' }} disabled={busy} onClick={confirmar}>
              ✅ Confirmar configuración
            </button>
          )}
          {selConfig.confirmado && (
            <div className="wz-actions">
              <button type="button" className="btn-outline" onClick={() => { setStep(4); setErr(''); setOk(''); }}>← Configuración</button>
              <button type="button" className="btn-outline" onClick={() => { setStep(3); setErr(''); setOk(''); }}>Pesómetros</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
