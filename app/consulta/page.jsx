'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, today } from '../../lib/client';

function toNum(v) {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function calcStats(valores, min, max) {
  const nums = (valores || []).map(toNum).filter((n) => n != null);
  const total = nums.length;
  const prom = total ? nums.reduce((a, b) => a + b, 0) / total : null;
  const canRange = min != null && max != null;
  const ok = canRange ? nums.filter((n) => n >= min && n <= max).length : null;
  const low = min != null ? nums.filter((n) => n < min).length : null;
  const high = max != null ? nums.filter((n) => n > max).length : null;
  return { total, prom, ok, low, high };
}

function pesoClass(v, min, max) {
  const n = toNum(v);
  if (n == null) return 'empty';
  if (min != null && n < min) return 'low';
  if (max != null && n > max) return 'high';
  return 'ok';
}

function ConfigBlock({ cfg, cal }) {
  const min = cal?.peso_min ?? null;
  const max = cal?.peso_max ?? null;
  const m = cfg.muestreo;
  const vals = m?.valores || [];
  const st = calcStats(vals, min, max);
  const corr = cfg.tipo === 'correccion';
  return (
    <div className={'cons-cfg ' + (corr ? 'is-corr' : 'is-ini')}>
      <div className="cons-cfg-head">
        <span className={'tag ' + (corr ? 'warn' : 'info')}>{corr ? 'Corrección' : 'Inicial'}</span>
        {cfg.confirmado
          ? <span className="tag ok">✓ confirmada</span>
          : <span className="tag neutral">sin confirmar</span>}
        <span className="muted cons-side">{cfg.creado_por || '—'} · {cfg.creado_en || '—'}</span>
      </div>

      <div className="cons-vals">
        <div><span>Vibrado fino</span><b>{cfg.vibrado_fino ?? '—'}</b></div>
        <div><span>Vibrado rápido</span><b>{cfg.vibrado_rapido ?? '—'}</b></div>
        <div><span>Fusión automática</span><b>{cfg.fusion_auto ?? '—'}</b></div>
      </div>

      {m ? (
        <>
          <div className="cons-wts">
            {Array.from({ length: 10 }, (_, i) => {
              const n = toNum(vals[i]);
              return (
                <span key={i} className={'cons-wt ' + pesoClass(vals[i], min, max)} title={`M${i + 1}`}>
                  {n == null ? '—' : n}
                </span>
              );
            })}
          </div>
          <div className="cons-stats">
            <span>Promedio <b>{st.prom != null ? st.prom.toFixed(2) : '—'} g</b></span>
            {st.ok != null && <span>En rango <b>{st.ok}/{st.total}</b></span>}
            {st.low != null && <span className={st.low ? 'bad' : ''}>Bajos <b>{st.low}</b></span>}
            {st.high != null && <span className={st.high ? 'warn' : ''}>Altos <b>{st.high}</b></span>}
            <span className="muted">muestreó {m.creado_por || '—'} · {m.creado_en || '—'}</span>
          </div>
        </>
      ) : (
        <div className="muted" style={{ marginTop: 8 }}>Sin muestreo registrado para esta configuración.</div>
      )}
    </div>
  );
}

function PesometroBlock({ p, cal }) {
  const has = p.configs.length > 0;
  const hasCorr = p.configs.some((c) => c.tipo === 'correccion');
  return (
    <div className={'cons-pes' + (has ? '' : ' empty')}>
      <div className="cons-pes-head">
        <b>Pesómetro {p.codigo}</b>
        {!has && <span className="muted">sin configurar</span>}
        {has && <span className="pill">{p.configs.length} config</span>}
        {hasCorr && <span className="tag warn">con corrección</span>}
      </div>
      {p.configs.map((c) => <ConfigBlock key={c.id} cfg={c} cal={cal} />)}
    </div>
  );
}

function ProgramaCard({ prog }) {
  const cal = prog.calibracion;
  const cfgs = prog.pesometros.flatMap((p) => p.configs);
  const nCfg = cfgs.length;
  const nMuest = cfgs.filter((c) => c.muestreo).length;
  const nCorr = cfgs.filter((c) => c.tipo === 'correccion').length;
  return (
    <section className="card cons-prog">
      <div className="cons-prog-head">
        <div>
          <h2 className="cons-fmt">{prog.formato}</h2>
          <div className="pillbar">
            <span className="pill">{prog.turno}</span>
            <span className="pill">{nCfg} configuración(es)</span>
            <span className="pill">{nMuest} muestreo(s)</span>
            {nCorr > 0 && <span className="tag warn">{nCorr} corrección(es)</span>}
          </div>
        </div>
        <div className="muted cons-prog-meta">
          Programa #{prog.id}<br />creado por {prog.creado_por || '—'}
        </div>
      </div>

      <div className="cons-general">
        <h3>Datos generales</h3>
        {cal ? (
          <div className="cons-grid4">
            <div><span>Controlador</span><b>{cal.controlador || '—'}</b></div>
            <div><span>Peso objetivo</span><b>{cal.peso_objetivo ?? '—'} g</b></div>
            <div><span>Peso mínimo</span><b>{cal.peso_min ?? '—'} g</b></div>
            <div><span>Peso máximo</span><b>{cal.peso_max ?? '—'} g</b></div>
          </div>
        ) : (
          <div className="msg err" style={{ margin: 0 }}>Sin datos generales (calibración) registrados.</div>
        )}
      </div>

      <h3>Pesómetros y muestreos</h3>
      {prog.pesometros.length === 0 ? (
        <div className="muted">La línea no tiene pesómetros configurados en el maestro.</div>
      ) : (
        <div className="cons-pes-list">
          {prog.pesometros.map((p) => <PesometroBlock key={p.id} p={p} cal={cal} />)}
        </div>
      )}
    </section>
  );
}

export default function Consulta() {
  const [fecha, setFecha] = useState(today());
  const [lineaId, setLineaId] = useState('');
  const [lineas, setLineas] = useState([]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/api/masters/lineas')
      .then((ls) => {
        setLineas(ls);
        setLineaId((prev) => prev || (ls[0] ? String(ls[0].id) : ''));
      })
      .catch((e) => setErr(e.message));
  }, []);

  const consultar = useCallback(async (f = fecha, l = lineaId) => {
    if (!f || !l) { setData(null); return; }
    setBusy(true); setErr('');
    try {
      const d = await api(`/api/consulta?fecha=${encodeURIComponent(f)}&linea_id=${encodeURIComponent(l)}`);
      setData(d);
    } catch (e) {
      setErr(e.message);
      setData(null);
    } finally {
      setBusy(false);
    }
  }, [fecha, lineaId]);

  useEffect(() => {
    if (fecha && lineaId) consultar(fecha, lineaId);
  }, [fecha, lineaId, consultar]);

  const resumen = (() => {
    if (!data) return null;
    const cfgs = data.programas.flatMap((p) => p.pesometros.flatMap((pm) => pm.configs));
    return {
      formatos: data.programas.length,
      configs: cfgs.length,
      muestreos: cfgs.filter((c) => c.muestreo).length,
      correcciones: cfgs.filter((c) => c.tipo === 'correccion').length,
    };
  })();

  return (
    <div className="cons">
      <h1>Consulta por fecha y línea</h1>
      <p className="muted" style={{ marginTop: -4 }}>
        Seleccione la fecha y la línea para ver los formatos trabajados, su configuración, pesómetros, muestreos y correcciones.
      </p>

      <div className="card cons-filter">
        <div className="row">
          <div>
            <label>Fecha</label>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div>
            <label>Línea</label>
            <select value={lineaId} onChange={(e) => setLineaId(e.target.value)}>
              <option value="">— seleccione —</option>
              {lineas.map((l) => (
                <option key={l.id} value={l.id}>{l.codigo}{l.nombre ? ' · ' + l.nombre : ''}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: 'none', display: 'flex', alignItems: 'flex-end' }}>
            <button type="button" onClick={() => consultar()} disabled={busy || !fecha || !lineaId}>
              {busy ? 'Consultando…' : '↻ Actualizar'}
            </button>
          </div>
        </div>
      </div>

      {err && <div className="msg err">{err}</div>}

      {busy && !data && <div className="muted" style={{ padding: 12 }}>Cargando…</div>}

      {data && (
        <>
          <div className="cons-summary">
            <span className="pill">📅 {data.fecha}</span>
            <span className="pill">Línea {data.linea.codigo}{data.linea.nombre ? ' · ' + data.linea.nombre : ''}</span>
            <span className="pill">🗂 {resumen.formatos} formato(s)</span>
            <span className="pill">⚙ {resumen.configs} configuración(es)</span>
            <span className="pill">🧪 {resumen.muestreos} muestreo(s)</span>
            {resumen.correcciones > 0 && <span className="tag warn">{resumen.correcciones} corrección(es)</span>}
          </div>

          {data.programas.length === 0 ? (
            <div className="card">
              <div className="muted">No se encontraron programas para <b>{data.fecha}</b> en la línea <b>{data.linea.codigo}</b>.</div>
            </div>
          ) : (
            data.programas.map((p) => <ProgramaCard key={p.id} prog={p} />)
          )}
        </>
      )}
    </div>
  );
}
