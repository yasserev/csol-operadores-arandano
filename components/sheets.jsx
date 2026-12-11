'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/client';

const TIPOS = {
  lineas: { label: 'Líneas', cols: [{ k: 'codigo', l: 'Código', req: true, w: 130 }, { k: 'nombre', l: 'Nombre', w: 240 }] },
  pesometros: {
    label: 'Pesómetros',
    parent: { table: 'lineas', key: 'linea_id', label: 'Línea' },
    cols: [{ k: 'codigo', l: 'Pesómetro', req: true, w: 160 }],
  },
  formatos: { label: 'Formatos', cols: [{ k: 'nombre', l: 'Formato', req: true, w: 240 }] },
  controladores: { label: 'Controladores', cols: [{ k: 'nombre', l: 'Controlador', req: true, w: 280 }] },
};

export const SHEETS = [
  ['lineas', 'Líneas'],
  ['pesometros', 'Pesómetros'],
  ['formatos', 'Formatos'],
  ['controladores', 'Controladores'],
];

const keyOf = (r) => String(r.id);
const snap = (r, cols) => JSON.stringify({
  ...Object.fromEntries(cols.map((c) => [c.k, String(r[c.k] ?? '')])),
  active: r.active !== false,
});

function Sheet({ table, onDirty }) {
  const def = TIPOS[table];
  const columns = useMemo(() => [
    ...(def.parent ? [{ k: def.parent.key, l: def.parent.label, type: 'parent', w: 220 }] : []),
    ...def.cols.map((c) => ({ ...c, type: c.n ? 'number' : 'text' })),
  ], [def]);

  const [rows, setRows] = useState([]);
  const [parents, setParents] = useState([]);
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState('');
  const [parentFilter, setParentFilter] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState({});
  const [focusReq, setFocusReq] = useState(null);
  const seq = useRef(0);
  const orig = useRef(new Map());

  const parentName = useCallback((id) => {
    const p = parents.find((x) => Number(x.id) === Number(id));
    if (!p) return id ?? '';
    return p.codigo ? `${p.codigo}${p.nombre ? ' · ' + p.nombre : ''}` : p.nombre;
  }, [parents]);

  const load = useCallback(async () => {
    setErr('');
    try {
      const data = await api(`/api/masters/${table}?all=${showAll ? 1 : 0}`);
      setRows(data);
      orig.current = new Map(data.map((r) => [keyOf(r), snap(r, columns)]));
      setRowErr({});
    } catch (e) { setErr(e.message); }
  }, [table, showAll, columns]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!def.parent) { setParents([]); return; }
    api(`/api/masters/${def.parent.table}?all=1`).then(setParents).catch(() => {});
  }, [def]);

  function isDirty(r) {
    if (r._new || r._deleted) return true;
    return snap(r, columns) !== orig.current.get(keyOf(r));
  }

  const dirtyRows = rows.filter(isDirty);

  useEffect(() => { if (onDirty) onDirty(dirtyRows.length > 0); }, [dirtyRows.length, onDirty]);

  useEffect(() => {
    if (dirtyRows.length === 0) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirtyRows.length]);

  const visible = rows
    .filter((r) => r._deleted || r._new || r.active !== false || showAll)
    .filter((r) => !def.parent || !parentFilter || String(r[def.parent.key]) === parentFilter)
    .filter((r) => {
      const q = filter.trim().toLowerCase();
      if (!q) return true;
      return columns.some((c) => String(c.type === 'parent' ? parentName(r[c.k]) : r[c.k] ?? '').toLowerCase().includes(q));
    });

  const setCell = (rk, k, v) => {
    setRows((rs) => rs.map((r) => (keyOf(r) === rk ? { ...r, [k]: v } : r)));
  };

  const mkNew = () => {
    seq.current += 1;
    const r = { id: 'new-' + seq.current, _new: true, active: true };
    for (const c of columns) r[c.k] = c.type === 'parent' ? (parentFilter || (parents[0] ? String(parents[0].id) : '')) : '';
    return r;
  };

  const addRow = (focusCol) => {
    const r = mkNew();
    setRows((rs) => [...rs, r]);
    if (focusCol !== false) setFocusReq({ rk: keyOf(r), ck: focusCol || columns[0].k });
    return r;
  };

  const removeRow = (r) => {
    if (r._new) setRows((rs) => rs.filter((x) => keyOf(x) !== keyOf(r)));
    else setRows((rs) => rs.map((x) => (keyOf(x) === keyOf(r) ? { ...x, _deleted: !x._deleted } : x)));
  };

  const focusCell = (rk, ck) => setFocusReq({ rk, ck });

  useEffect(() => {
    if (!focusReq) return;
    const el = document.querySelector(`[data-r="${focusReq.rk}"][data-c="${focusReq.ck}"]`);
    if (el) { el.focus(); if (el.select) el.select(); }
    setFocusReq(null);
  }, [focusReq, rows]);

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

  const onPaste = (e, r, c) => {
    const text = e.clipboardData?.getData('text') || '';
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    e.preventDefault();
    const matrix = text.replace(/\r/g, '').split('\n').filter((l) => l.length).map((l) => l.split('\t'));
    const startC = columns.findIndex((x) => x.k === c.k);
    const startR = rows.findIndex((x) => keyOf(x) === keyOf(r));
    const next = [...rows];
    let created = 0;
    matrix.forEach((line, di) => {
      const idx = startR + di;
      if (idx >= next.length) { next.push(mkNew()); created++; }
      const target = { ...next[idx] };
      line.forEach((val, dj) => {
        const col = columns[startC + dj];
        if (col && col.type !== 'parent') target[col.k] = val.trim();
      });
      next[idx] = target;
    });
    setRows(next);
    setOk(created ? `Pegado: ${matrix.length} fila(s) · ${created} nueva(s) sin guardar` : `Pegado: ${matrix.length} fila(s)`);
  };

  const save = async () => {
    setBusy(true); setErr(''); setOk(''); setRowErr({});
    const problems = {};
    for (const r of rows) {
      if (r._deleted) continue;
      for (const c of columns) {
        if ((c.req || c.type === 'parent') && !String(r[c.k] ?? '').trim()) problems[keyOf(r)] = `Falta ${c.l}`;
      }
    }
    if (Object.keys(problems).length) {
      setRowErr(problems);
      setErr('Complete los campos obligatorios marcados en rojo.');
      setBusy(false);
      return;
    }

    let saved = 0;
    for (const r of [...rows]) {
      const rk = keyOf(r);
      try {
        if (r._deleted) {
          await api(`/api/masters/${table}?id=${r.id}`, { method: 'DELETE' });
          if (showAll) {
            const nr = { ...r, active: false, _deleted: false };
            setRows((rs) => rs.map((x) => (keyOf(x) === rk ? nr : x)));
            orig.current.set(rk, snap(nr, columns));
          } else {
            setRows((rs) => rs.filter((x) => keyOf(x) !== rk));
            orig.current.delete(rk);
          }
          saved++;
        } else if (r._new) {
          const body = Object.fromEntries(columns.map((c) => [c.k, r[c.k]]));
          const row = await api(`/api/masters/${table}`, { method: 'POST', body });
          setRows((rs) => rs.map((x) => (keyOf(x) === rk ? row : x)));
          orig.current.set(keyOf(row), snap(row, columns));
          saved++;
        } else {
          const oRow = JSON.parse(orig.current.get(rk) || '{}');
          const body = {};
          for (const c of columns) {
            const val = r[c.k] ?? '';
            if (String(val) !== String(oRow[c.k] ?? '')) body[c.k] = val;
          }
          if ((r.active !== false) !== oRow.active) body.active = r.active !== false;
          if (Object.keys(body).length) {
            const row = await api(`/api/masters/${table}?id=${r.id}`, { method: 'PUT', body });
            setRows((rs) => rs.map((x) => (keyOf(x) === rk ? row : x)));
            orig.current.set(rk, snap(row, columns));
            saved++;
          }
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

  const discard = () => { setOk(''); setErr(''); load(); };

  return (
    <div>
      <div className="sheet-toolbar">
        <input className="sheet-search" placeholder="Buscar…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {def.parent && (
          <select className="sheet-filter" value={parentFilter} onChange={(e) => setParentFilter(e.target.value)}>
            <option value="">Todas las {def.parent.label.toLowerCase()}s</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{parentName(p.id)}</option>)}
          </select>
        )}
        <label className="sheet-check">
          <input type="checkbox" checked={showAll}
            onChange={(e) => {
              if (dirtyRows.length && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
              setShowAll(e.target.checked);
            }} /> Ver inactivos
        </label>
        <span style={{ flex: 1, minWidth: 0 }} />
        <button type="button" className="btn-outline" onClick={() => addRow()} disabled={busy}>＋ Agregar fila</button>
        <button type="button" className="btn-outline" onClick={discard} disabled={busy || dirtyRows.length === 0}>Descartar</button>
        <button type="button" onClick={save} disabled={busy || dirtyRows.length === 0}>
          {busy ? 'Guardando…' : dirtyRows.length ? `Guardar (${dirtyRows.length})` : 'Guardar'}
        </button>
      </div>

      {err && <div className="msg err">{err}</div>}
      {ok && <div className="msg ok">{ok}</div>}

      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th className="idx">#</th>
              {columns.map((c) => <th key={c.k} style={{ minWidth: c.w || 160 }}>{c.l}</th>)}
              <th style={{ minWidth: 90 }}>Estado</th>
              <th style={{ width: 54 }} />
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => {
              const rk = keyOf(r);
              const dirty = isDirty(r);
              const bad = rowErr[rk];
              return (
                <tr key={rk} className={(dirty ? 'dirty ' : '') + (r._deleted ? 'del ' : '') + (bad ? 'err' : '')} title={bad || ''}>
                  <td className="idx">{i + 1}</td>
                  {columns.map((c) => (
                    <td key={c.k}>
                      {c.type === 'parent' ? (
                        <select className="cell-select" data-r={rk} data-c={c.k} value={r[c.k] ?? ''}
                          onChange={(e) => setCell(rk, c.k, e.target.value)} disabled={r._deleted || busy}>
                          <option value="">—</option>
                          {parents.map((p) => <option key={p.id} value={p.id}>{parentName(p.id)}</option>)}
                        </select>
                      ) : (
                        <input className="cell" data-r={rk} data-c={c.k} value={r[c.k] ?? ''}
                          onChange={(e) => setCell(rk, c.k, e.target.value)}
                          onKeyDown={(e) => onKeyDown(e, r, c)}
                          onPaste={(e) => onPaste(e, r, c)}
                          disabled={r._deleted || busy}
                          placeholder={c.req ? 'obligatorio' : ''} />
                      )}
                    </td>
                  ))}
                  <td>
                    {r._new ? <span className="tag ok">nuevo</span>
                      : r._deleted ? <span className="tag bad">por eliminar</span>
                        : (
                          <label className="sheet-active">
                            <input type="checkbox" checked={r.active !== false} disabled={busy}
                              onChange={(e) => setCell(rk, 'active', e.target.checked)} />
                            activo
                          </label>
                        )}
                  </td>
                  <td>
                    <button type="button" className="btn-outline sheet-btn" disabled={busy}
                      onClick={() => removeRow(r)}
                      title={r._new ? 'Quitar fila' : r._deleted ? 'Deshacer' : 'Desactivar'}>
                      {r._new ? '✕' : r._deleted ? '↺' : '🗑'}
                    </button>
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr><td colSpan={columns.length + 3} className="muted" style={{ padding: 16 }}>Sin registros.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="muted sheet-help">
        Haga clic en una celda y escriba. <b>Enter</b> baja a la siguiente fila. Puede pegar un bloque desde Excel con <b>Ctrl+V</b>.
        Los cambios se aplican al pulsar <b>Guardar</b>; 🗑 desactiva el registro (se puede reactivar con «Ver inactivos»).
      </p>
    </div>
  );
}

export default function Sheets() {
  const [sub, setSub] = useState('lineas');
  const [dirty, setDirty] = useState(false);
  const change = (t) => {
    if (t === sub) return;
    if (dirty && !confirm('Hay cambios sin guardar en esta hoja. ¿Cambiar de hoja y descartarlos?')) return;
    setDirty(false);
    setSub(t);
  };
  return (
    <div>
      <div className="sheet-tabs">
        {SHEETS.map(([t, label]) => (
          <button key={t} type="button" className={'chip' + (sub === t ? ' on' : '')} onClick={() => change(t)}>{label}</button>
        ))}
      </div>
      <Sheet key={sub} table={sub} onDirty={setDirty} />
    </div>
  );
}
