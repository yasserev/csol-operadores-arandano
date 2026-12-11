'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/client';

const todayStr = () => new Date().toISOString().slice(0, 10);
const TURNOS = [{ v: 'Turno 1', t: 'Turno 1' }, { v: 'Turno 2', t: 'Turno 2' }];
const TIPOS = [{ v: 'inicial', t: 'Inicial' }, { v: 'correccion', t: 'Corrección' }];

const pick = (r, fields) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null]));

const mCol = (i) => ({
  k: 'm' + (i + 1),
  l: 'M' + (i + 1),
  type: 'number',
  w: 74,
  get: (r) => (Array.isArray(r.valores) ? r.valores[i] : '') ?? '',
  set: (r, v) => {
    const a = Array.isArray(r.valores) ? [...r.valores] : [];
    while (a.length < 10) a.push(null);
    a[i] = v;
    return { ...r, valores: a };
  },
});

const DEFS = {
  programas: {
    label: 'Programas',
    fields: ['fecha', 'turno', 'linea_id', 'formato_id'],
    cols: [
      { k: 'fecha', l: 'Fecha', type: 'date', req: true, w: 145 },
      { k: 'turno', l: 'Turno', type: 'select', opts: TURNOS, req: true, w: 120 },
      { k: 'linea_id', l: 'Línea', type: 'select', optKey: 'lineas', label: (o) => `${o.codigo}${o.nombre ? ' · ' + o.nombre : ''}`, req: true, w: 190 },
      { k: 'formato_id', l: 'Formato', type: 'select', optKey: 'formatos', label: (o) => o.nombre, req: true, w: 160 },
    ],
    defaults: (o) => ({ fecha: todayStr(), turno: 'Turno 1', linea_id: o.lineas?.[0]?.id ?? '', formato_id: o.formatos?.[0]?.id ?? '' }),
    toBody: (r) => pick(r, ['fecha', 'turno', 'linea_id', 'formato_id']),
  },

  calibraciones: {
    label: 'Calibraciones',
    fields: ['programa_id', 'controlador_id', 'peso_objetivo', 'peso_min', 'peso_max'],
    cols: [
      { k: 'programa_id', l: 'Programa', type: 'select', optKey: 'programas', label: (o) => o.label, req: true, w: 330 },
      { k: 'controlador_id', l: 'Controlador', type: 'select', optKey: 'controladores', label: (o) => o.nombre, w: 230 },
      { k: 'peso_objetivo', l: 'Peso objetivo', type: 'number', req: true, w: 120 },
      { k: 'peso_min', l: 'Peso mínimo', type: 'number', req: true, w: 120 },
      { k: 'peso_max', l: 'Peso máximo', type: 'number', req: true, w: 120 },
    ],
    defaults: (o) => ({ programa_id: o.programas?.[0]?.id ?? '', controlador_id: '', peso_objetivo: '', peso_min: '', peso_max: '' }),
    toBody: (r) => pick(r, ['programa_id', 'controlador_id', 'peso_objetivo', 'peso_min', 'peso_max']),
  },

  configs: {
    label: 'Configuraciones',
    fields: ['calibracion_id', 'pesometro_id', 'tipo', 'vibrado_fino', 'vibrado_rapido', 'fusion_auto', 'confirmado'],
    cols: [
      { k: 'calibracion_id', l: 'Programa (calibración)', type: 'select', optKey: 'calibraciones', label: (o) => o.label, req: true, w: 330,
        onChange: (row, v, options) => {
          const cal = (options.calibraciones || []).find((c) => Number(c.id) === Number(v));
          if (!cal) return row;
          const pm = (options.pesometros || []).find((p) => Number(p.id) === Number(row.pesometro_id));
          if (pm && Number(pm.linea_id) !== Number(cal.linea_id)) return { ...row, pesometro_id: '' };
          return row;
        } },
      { k: 'pesometro_id', l: 'Pesómetro', type: 'select', optKey: 'pesometros', label: (o) => o.codigo, req: true, w: 130,
        filter: (o, row, options) => {
          const cal = (options.calibraciones || []).find((c) => Number(c.id) === Number(row.calibracion_id));
          return !cal || Number(o.linea_id) === Number(cal.linea_id);
        } },
      { k: 'tipo', l: 'Tipo', type: 'select', opts: TIPOS, req: true, w: 120 },
      { k: 'vibrado_fino', l: 'Vib. fino', type: 'number', req: true, w: 105 },
      { k: 'vibrado_rapido', l: 'Vib. rápido', type: 'number', req: true, w: 110 },
      { k: 'fusion_auto', l: 'Fusión', type: 'number', req: true, w: 105 },
      { k: 'confirmado', l: 'Confirmado', type: 'bool', w: 105 },
    ],
    defaults: (o) => {
      const cal = o.calibraciones?.[0];
      const pm = (o.pesometros || []).find((p) => cal && Number(p.linea_id) === Number(cal.linea_id));
      return {
        calibracion_id: cal?.id ?? '', pesometro_id: pm?.id ?? '', tipo: 'inicial',
        vibrado_fino: '', vibrado_rapido: '', fusion_auto: '', confirmado: false,
      };
    },
    toBody: (r) => pick(r, ['calibracion_id', 'pesometro_id', 'tipo', 'vibrado_fino', 'vibrado_rapido', 'fusion_auto', 'confirmado']),
  },

  muestreos: {
    label: 'Muestreos',
    fields: ['config_pesometro_id'],
    cols: [
      { k: 'config_pesometro_id', l: 'Configuración', type: 'select', optKey: 'configs', req: true, w: 400,
        label: (o) => `${o.programa} · ${o.pesometro} · ${o.tipo === 'inicial' ? 'Inicial' : 'Corrección'}` },
      ...Array.from({ length: 10 }, (_, i) => mCol(i)),
    ],
    defaults: (o) => ({ config_pesometro_id: o.configs?.[0]?.id ?? '', valores: Array(10).fill(null) }),
    toBody: (r) => ({
      config_pesometro_id: r.config_pesometro_id,
      valores: (Array.isArray(r.valores) ? r.valores : []).slice(0, 10).map((v) => (v === '' || v == null ? null : v)),
    }),
    valores: true,
  },
};

const FACT_TABS = [
  ['programas', 'Programas'],
  ['calibraciones', 'Calibraciones'],
  ['configs', 'Configuraciones'],
  ['muestreos', 'Muestreos'],
];

const keyOf = (r) => String(r.id);

function optList(col, options) {
  if (col.opts) return col.opts;
  return (options?.[col.optKey] || []).map((o) => ({
    v: o.id,
    t: col.label ? col.label(o) : String(o.nombre ?? o.codigo ?? o.id),
    raw: o,
  }));
}

function optLabel(col, value, options) {
  const o = optList(col, options).find((x) => String(x.v) === String(value));
  return o ? o.t : value;
}

function cellText(row, col, options) {
  if (col.type === 'select') return String(optLabel(col, row[col.k], options) ?? '');
  if (col.type === 'bool') return row[col.k] ? 'Sí' : 'No';
  return String((col.get ? col.get(row) : row[col.k]) ?? '');
}

function snapshot(def, row) {
  const o = Object.fromEntries(def.fields.map((f) => [f, String(row[f] ?? '')]));
  if (def.valores) o.valores = JSON.stringify((row.valores || []).map((v) => (v == null ? '' : String(v))));
  return JSON.stringify(o);
}

function FilterMenu({ col, rows, options, current, anchor, onApply, onClose }) {
  const values = useMemo(() => {
    const s = new Set();
    for (const r of rows) s.add(cellText(r, col, options));
    return [...s].sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }));
  }, [rows, col, options]);
  const [sel, setSel] = useState(() => (current?.type === 'values' ? new Set(current.values) : new Set(values)));
  const [q, setQ] = useState('');

  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const shown = values.filter((v) => v.toLowerCase().includes(q.trim().toLowerCase()));
  const allChecked = values.length > 0 && values.every((v) => sel.has(v));
  const toggle = (v) => setSel((prev) => {
    const n = new Set(prev);
    if (n.has(v)) n.delete(v); else n.add(v);
    return n;
  });

  if (typeof document === 'undefined') return null;
  const top = Math.min(anchor.bottom + 4, (window.innerHeight || 800) - 380);
  const left = Math.max(8, Math.min(anchor.left, (window.innerWidth || 1200) - 296));

  return createPortal(
    <>
      <div className="filter-overlay" onClick={onClose} />
      <div className="filter-menu" style={{ top, left }} onClick={(e) => e.stopPropagation()}>
        <div className="filter-head">
          <b>{col.l}</b>
          <button type="button" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <input className="filter-search" placeholder="Buscar valor…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <label className="filter-all">
          <input type="checkbox" checked={allChecked}
            onChange={(e) => setSel(e.target.checked ? new Set(values) : new Set())} />
          (Seleccionar todo)
        </label>
        <div className="filter-list">
          {shown.map((v) => (
            <label key={v} className="filter-item">
              <input type="checkbox" checked={sel.has(v)} onChange={() => toggle(v)} />
              <span title={v}>{v === '' ? '(vacío)' : v}</span>
            </label>
          ))}
          {shown.length === 0 && <div className="muted" style={{ padding: 6 }}>Sin valores</div>}
        </div>
        <div className="filter-actions">
          <button type="button" className="btn-outline" onClick={() => onApply(null)}>Limpiar</button>
          <button type="button" onClick={() => onApply(allChecked ? null : [...sel])}>Aplicar</button>
        </div>
      </div>
    </>,
    document.body
  );
}

function FactGrid({ table, onDirty }) {
  const def = DEFS[table];
  const [rows, setRows] = useState([]);
  const [options, setOptions] = useState({});
  const [dates, setDates] = useState({ desde: '', hasta: '' });
  const [applied, setApplied] = useState({ desde: '', hasta: '' });
  const [meta, setMeta] = useState({ limited: true, capped: false, desde: '', hasta: '' });
  const [colFilters, setColFilters] = useState({});
  const [openFilter, setOpenFilter] = useState(null); // { col, rect }
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState({});
  const [focusReq, setFocusReq] = useState(null);
  const [editCell, setEditCell] = useState(null);
  const seq = useRef(0);
  const orig = useRef(new Map());

  const load = useCallback(async () => {
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (applied.desde) qs.set('desde', applied.desde);
      if (applied.hasta) qs.set('hasta', applied.hasta);
      const data = await api(`/api/admin/facts/${table}${qs.toString() ? '?' + qs.toString() : ''}`);
      setRows(data.rows || []);
      setOptions(data.options || {});
      setMeta({ limited: data.limited, capped: data.capped, desde: data.desde, hasta: data.hasta });
      orig.current = new Map((data.rows || []).map((r) => [keyOf(r), snapshot(def, r)]));
      setRowErr({});
    } catch (e) { setErr(e.message); }
  }, [table, def, applied]);

  useEffect(() => { load(); }, [load]);

  const isDirty = (r) => {
    if (r._new || r._deleted) return true;
    return snapshot(def, r) !== orig.current.get(keyOf(r));
  };
  const dirtyRows = rows.filter(isDirty);

  useEffect(() => { if (onDirty) onDirty(dirtyRows.length > 0); }, [dirtyRows.length, onDirty]);
  useEffect(() => {
    if (dirtyRows.length === 0) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirtyRows.length]);

  const filtered = rows.filter((r) => {
    for (const [k, f] of Object.entries(colFilters)) {
      const col = def.cols.find((c) => c.k === k);
      if (!col || f.type !== 'values') continue;
      if (!f.values.includes(cellText(r, col, options))) return false;
    }
    const q = filter.trim().toLowerCase();
    return !q || def.cols.some((c) => cellText(r, c, options).toLowerCase().includes(q));
  });

  const activeFilters = Object.keys(colFilters).length;

  const setCell = (rk, col, v) => {
    setRows((rs) => rs.map((r) => {
      if (keyOf(r) !== rk) return r;
      let next = col.set ? col.set(r, v) : { ...r, [col.k]: v };
      if (col.onChange) next = col.onChange(next, v, options);
      return next;
    }));
  };

  const mkNew = () => {
    seq.current += 1;
    return { id: 'new-' + seq.current, _new: true, ...def.defaults(options) };
  };

  const addRow = (focusCol) => {
    const r = mkNew();
    setRows((rs) => [...rs, r]);
    if (focusCol !== false) setFocusReq({ rk: keyOf(r), ck: focusCol || def.cols[0].k });
    return r;
  };

  const removeRow = (r) => {
    const msg = table === 'programas'
      ? 'Se eliminará el programa con su calibración, configuraciones y muestreos. ¿Continuar?'
      : table === 'calibraciones'
        ? 'Se eliminará la calibración con sus configuraciones y muestreos. ¿Continuar?'
        : table === 'configs'
          ? 'Se eliminará la configuración y su muestreo. ¿Continuar?'
          : '¿Eliminar este muestreo?';
    if (!r._new && !r._deleted && !confirm(msg)) return;
    if (r._new) setRows((rs) => rs.filter((x) => keyOf(x) !== keyOf(r)));
    else setRows((rs) => rs.map((x) => (keyOf(x) === keyOf(r) ? { ...x, _deleted: !x._deleted } : x)));
  };

  useEffect(() => {
    if (!focusReq) return;
    const el = document.querySelector(`[data-r="${focusReq.rk}"][data-c="${focusReq.ck}"]`);
    if (el) { el.focus(); if (el.select) el.select(); }
    setFocusReq(null);
  }, [focusReq, rows]);

  const focusCell = (rk, ck) => setFocusReq({ rk, ck });

  const onKeyDown = (e, r, c) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const idx = rows.findIndex((x) => keyOf(x) === keyOf(r));
    const next = rows.slice(idx + 1).find((x) => !x._deleted);
    if (next) focusCell(keyOf(next), c.k);
    else {
      const nr = addRow(false);
      setFocusReq({ rk: keyOf(nr), ck: c.k });
    }
  };

  const clientValidate = (r) => {
    for (const c of def.cols) {
      if (c.req && !String(c.get ? c.get(r) : r[c.k] ?? '').trim()) return `Falta ${c.l}`;
    }
    if (table === 'calibraciones') {
      const min = parseFloat(r.peso_min), max = parseFloat(r.peso_max);
      if (!(min < max)) return 'El peso mínimo debe ser menor al máximo';
    }
    if (table === 'muestreos') {
      const vals = (r.valores || []).map((v) => parseFloat(v)).filter((n) => !isNaN(n));
      if (!vals.length) return 'Registre al menos un peso o elimine la fila';
    }
    return '';
  };

  const save = async () => {
    setBusy(true); setErr(''); setOk(''); setRowErr({});
    const problems = {};
    for (const r of rows) {
      if (r._deleted) continue;
      const m = clientValidate(r);
      if (m) problems[keyOf(r)] = m;
    }
    if (Object.keys(problems).length) {
      setRowErr(problems);
      setErr('Corrija las filas marcadas en rojo.');
      setBusy(false);
      return;
    }

    let saved = 0;
    for (const r of [...rows]) {
      const rk = keyOf(r);
      try {
        if (r._deleted) {
          await api(`/api/admin/facts/${table}?id=${r.id}`, { method: 'DELETE' });
          setRows((rs) => rs.filter((x) => keyOf(x) !== rk));
          orig.current.delete(rk);
          saved++;
        } else if (r._new) {
          const row = await api(`/api/admin/facts/${table}`, { method: 'POST', body: def.toBody(r) });
          setRows((rs) => rs.map((x) => (keyOf(x) === rk ? { ...r, id: row.id, _new: false } : x)));
          orig.current.set(String(row.id), snapshot(def, { ...r, id: row.id, _new: false }));
          saved++;
        } else if (isDirty(r)) {
          await api(`/api/admin/facts/${table}?id=${r.id}`, { method: 'PUT', body: def.toBody(r) });
          setRows((rs) => rs.map((x) => (keyOf(x) === rk ? { ...r, _new: false } : x)));
          orig.current.set(rk, snapshot(def, r));
          saved++;
        }
      } catch (e) {
        problems[rk] = e.message;
      }
    }
    setRowErr(problems);
    if (Object.keys(problems).length) {
      setErr(`${Object.keys(problems).length} fila(s) con error. Corrija y vuelva a guardar.`);
    } else {
      setOk(saved ? `${saved} cambio(s) guardado(s) ✓` : 'Sin cambios');
      if (saved) await load();
    }
    setBusy(false);
  };

  const buscar = () => {
    if (dates.desde && dates.hasta && dates.desde > dates.hasta) {
      setErr('La fecha "desde" no puede ser mayor que la "hasta".');
      return;
    }
    setErr(''); setOk('');
    setColFilters({});
    setApplied({ ...dates });
  };

  const verUltimos = () => {
    setDates({ desde: '', hasta: '' });
    setColFilters({});
    setApplied({ desde: '', hasta: '', _t: Date.now() });
  };

  const discard = () => { setOk(''); setErr(''); load(); };

  const applyFilter = (k, values) => {
    setColFilters((f) => {
      const n = { ...f };
      if (values == null) delete n[k];
      else n[k] = { type: 'values', values };
      return n;
    });
    setOpenFilter(null);
  };

  const exportExcel = async () => {
    if (!filtered.length) { setErr('No hay filas para exportar.'); return; }
    const header = [...def.cols.map((c) => c.l), 'Registró'];
    const data = filtered.filter((r) => !r._deleted).map((r) => {
      const o = {};
      for (const c of def.cols) {
        const v = c.get ? c.get(r) : r[c.k];
        if (c.type === 'bool') o[c.l] = v ? 'Sí' : 'No';
        else if (c.type === 'select') o[c.l] = optLabel(c, v, options) ?? '';
        else o[c.l] = v ?? '';
      }
      o['Registró'] = r.created_by || '';
      return o;
    });
    try {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.json_to_sheet(data, { header });
      ws['!cols'] = header.map((h, i) => ({ wch: i === header.length - 1 ? 16 : Math.min(34, Math.max(12, h.length + 4)) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, def.label.slice(0, 31));
      const rango = `${applied.desde || 'todos'}_${applied.hasta || 'todos'}`;
      XLSX.writeFile(wb, `${def.label.replace(/\s+/g, '_')}_${rango}.xlsx`);
      setOk(`Excel descargado (${data.length} fila(s)) ✓`);
    } catch (e) {
      setErr('No se pudo generar el Excel: ' + e.message);
    }
  };

  return (
    <div>
      <div className="sheet-toolbar sheet-dates">
        <label className="sheet-inline">
          <span>Desde</span>
          <input type="date" value={dates.desde} onChange={(e) => setDates({ ...dates, desde: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }} />
        </label>
        <label className="sheet-inline">
          <span>Hasta</span>
          <input type="date" value={dates.hasta} onChange={(e) => setDates({ ...dates, hasta: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }} />
        </label>
        <button type="button" onClick={buscar} disabled={busy}>Buscar</button>
        <button type="button" className="btn-outline" onClick={verUltimos} disabled={busy}>Últimos 500</button>
        <span style={{ flex: 1, minWidth: 0 }} />
        <button type="button" className="btn-ok" onClick={exportExcel} disabled={busy || !filtered.length}>⬇ Excel</button>
      </div>

      <div className="sheet-toolbar">
        <input className="sheet-search" placeholder="Buscar en la tabla…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="muted" style={{ fontSize: '.78rem' }}>{filtered.length} de {rows.length} fila(s)</span>
        {activeFilters > 0 && (
          <button type="button" className="btn-outline" onClick={() => setColFilters({})}>Limpiar filtros ({activeFilters})</button>
        )}
        <span style={{ flex: 1, minWidth: 0 }} />
        <button type="button" className="btn-outline" onClick={() => addRow()} disabled={busy}>＋ Agregar fila</button>
        <button type="button" className="btn-outline" onClick={discard} disabled={busy || dirtyRows.length === 0}>Descartar</button>
        <button type="button" onClick={save} disabled={busy || dirtyRows.length === 0}>
          {busy ? 'Guardando…' : dirtyRows.length ? `Guardar (${dirtyRows.length})` : 'Guardar'}
        </button>
      </div>

      <div className="muted" style={{ fontSize: '.75rem', margin: '-2px 0 10px' }}>
        {meta.limited
          ? 'Sin rango de fechas se muestran los últimos 500 registros. Use Desde/Hasta para consultar la base de datos por ese rango.'
          : `Rango ${meta.desde || 'inicio'} → ${meta.hasta || 'hoy'} · ${rows.length} registro(s)${meta.capped ? ' (límite 10 000, acote el rango)' : ''}.`}
        {' '}El Excel descarga lo que ve (búsqueda y filtros aplicados).
      </div>

      {err && <div className="msg err">{err}</div>}
      {ok && <div className="msg ok">{ok}</div>}

      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th className="idx">#</th>
              {def.cols.map((c) => (
                <th key={c.k} style={{ minWidth: c.w || 120 }}>
                  <span className="th-wrap">
                    <span>{c.l}</span>
                    <button type="button" className={'th-filter' + (colFilters[c.k] ? ' on' : '')}
                      onClick={(e) => setOpenFilter({ col: c, rect: e.currentTarget.getBoundingClientRect() })}
                      title={`Filtrar ${c.l}`}>▾</button>
                  </span>
                </th>
              ))}
              <th style={{ minWidth: 100 }}>Registró</th>
              <th style={{ width: 54 }} />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => {
              const rk = keyOf(r);
              const dirty = isDirty(r);
              const bad = rowErr[rk];
              return (
                <tr key={rk} className={(dirty ? 'dirty ' : '') + (r._deleted ? 'del ' : '') + (bad ? 'err' : '')} title={bad || ''}>
                  <td className="idx">{i + 1}</td>
                  {def.cols.map((c) => {
                    const val = c.get ? c.get(r) : (r[c.k] ?? '');
                    if (c.type === 'select') {
                      const list = optList(c, options).filter((o) => !c.filter || c.filter(o.raw, r, options));
                      const open = (editCell && editCell.rk === rk && editCell.ck === c.k) || r._new;
                      if (!open) {
                        return (
                          <td key={c.k}>
                            <button type="button" className="cell-select-btn" disabled={r._deleted || busy}
                              onClick={() => setEditCell({ rk, ck: c.k })} title={optLabel(c, val, options) || ''}>
                              {optLabel(c, val, options) || '—'}
                            </button>
                          </td>
                        );
                      }
                      return (
                        <td key={c.k}>
                          <select className="cell-select" data-r={rk} data-c={c.k} value={val ?? ''}
                            autoFocus={!!(editCell && editCell.rk === rk && editCell.ck === c.k)}
                            onChange={(e) => { setCell(rk, c, e.target.value); setEditCell(null); }}
                            onBlur={() => setEditCell(null)}
                            disabled={r._deleted || busy}>
                            <option value="">—</option>
                            {list.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
                          </select>
                        </td>
                      );
                    }
                    if (c.type === 'bool') {
                      return (
                        <td key={c.k} style={{ textAlign: 'center' }}>
                          <input type="checkbox" checked={!!val} disabled={r._deleted || busy}
                            onChange={(e) => setCell(rk, c, e.target.checked)} />
                        </td>
                      );
                    }
                    if (c.type === 'date') {
                      return (
                        <td key={c.k}>
                          <input type="date" className="cell" data-r={rk} data-c={c.k} value={val || ''}
                            onChange={(e) => setCell(rk, c, e.target.value)} disabled={r._deleted || busy} />
                        </td>
                      );
                    }
                    return (
                      <td key={c.k}>
                        <input className="cell" type={c.type === 'number' ? 'number' : 'text'}
                          inputMode={c.type === 'number' ? 'decimal' : undefined} step={c.type === 'number' ? '0.01' : undefined}
                          data-r={rk} data-c={c.k} value={val ?? ''}
                          onChange={(e) => setCell(rk, c, e.target.value)}
                          onKeyDown={(e) => onKeyDown(e, r, c)}
                          disabled={r._deleted || busy} />
                      </td>
                    );
                  })}
                  <td className="muted" style={{ padding: '0 8px', fontSize: '.75rem', whiteSpace: 'nowrap' }}>{r.created_by || '—'}</td>
                  <td>
                    <button type="button" className="btn-outline sheet-btn" disabled={busy}
                      onClick={() => removeRow(r)} title={r._new ? 'Quitar fila' : r._deleted ? 'Deshacer' : 'Eliminar'}>
                      {r._new ? '✕' : r._deleted ? '↺' : '🗑'}
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={def.cols.length + 3} className="muted" style={{ padding: 16 }}>Sin registros con los filtros aplicados.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="muted sheet-help">
        Edite las celdas y pulse <b>Guardar</b>. <b>Enter</b> baja a la siguiente fila. Use <b>▾</b> en cada columna para filtrar como en Excel.
        Eliminar un programa borra en cascada su calibración, configuraciones y muestreos.
      </p>

      {openFilter && (
        <FilterMenu
          key={openFilter.col.k}
          col={openFilter.col}
          rows={rows}
          options={options}
          current={colFilters[openFilter.col.k]}
          anchor={openFilter.rect}
          onApply={(v) => applyFilter(openFilter.col.k, v)}
          onClose={() => setOpenFilter(null)}
        />
      )}
    </div>
  );
}

export default function Facts() {
  const [sub, setSub] = useState('programas');
  const [dirty, setDirty] = useState(false);
  const change = (t) => {
    if (t === sub) return;
    if (dirty && !confirm('Hay cambios sin guardar. ¿Cambiar de tabla y descartarlos?')) return;
    setDirty(false);
    setSub(t);
  };
  return (
    <div>
      <div className="sheet-tabs">
        {FACT_TABS.map(([t, label]) => (
          <button key={t} type="button" className={'chip' + (sub === t ? ' on' : '')} onClick={() => change(t)}>{label}</button>
        ))}
      </div>
      <FactGrid key={sub} table={sub} onDirty={setDirty} />
    </div>
  );
}
