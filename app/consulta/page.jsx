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

function MuestreoChips({ valores, min, max }) {
  return (
    <div className="cons-wts-mini">
      {Array.from({ length: 10 }, (_, i) => {
        const n = toNum(valores?.[i]);
        return (
          <span key={i} className={'cons-wt ' + pesoClass(valores?.[i], min, max)} title={`M${i + 1}`}>
            {n == null ? '—' : n}
          </span>
        );
      })}
    </div>
  );
}

function ProgramaCard({ prog }) {
  const cal = prog.calibracion;
  const min = cal?.peso_min ?? null;
  const max = cal?.peso_max ?? null;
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

      <h3>Configuraciones y muestreos</h3>
      {prog.pesometros.length === 0 ? (
        <div className="muted">La línea no tiene pesómetros configurados en el maestro.</div>
      ) : (
        <div className="cons-table-wrap">
          <table className="cons-table">
            <thead>
              <tr>
                <th>Pesómetro</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th>Vib. fino</th>
                <th>Vib. rápido</th>
                <th>Fusión</th>
                <th>Muestreo (M1–M10)</th>
                <th>Prom. (g)</th>
                <th>En rango</th>
                <th>Bajos</th>
                <th>Altos</th>
                <th>Registró</th>
              </tr>
            </thead>
            <tbody>
              {prog.pesometros.map((p) => {
                if (p.configs.length === 0) {
                  return (
                    <tr key={p.id} className="empty">
                      <td><b>{p.codigo}</b></td>
                      <td colSpan={11} className="muted">Sin configurar</td>
                    </tr>
                  );
                }
                return p.configs.map((c) => {
                  const corr = c.tipo === 'correccion';
                  const vals = c.muestreo?.valores || [];
                  const st = calcStats(vals, min, max);
                  const hasM = !!c.muestreo;
                  return (
                    <tr key={c.id} className={corr ? 'is-corr' : ''}>
                      <td><b>{p.codigo}</b></td>
                      <td><span className={'tag ' + (corr ? 'warn' : 'info')}>{corr ? 'Corrección' : 'Inicial'}</span></td>
                      <td>
                        {c.confirmado
                          ? <span className="tag ok">✓ confirmada</span>
                          : <span className="tag neutral">pendiente</span>}
                      </td>
                      <td className="num">{c.vibrado_fino ?? '—'}</td>
                      <td className="num">{c.vibrado_rapido ?? '—'}</td>
                      <td className="num">{c.fusion_auto ?? '—'}</td>
                      <td>
                        {hasM
                          ? <MuestreoChips valores={vals} min={min} max={max} />
                          : <span className="muted">sin muestreo</span>}
                      </td>
                      <td className="num">{hasM && st.prom != null ? st.prom.toFixed(2) : '—'}</td>
                      <td className="num">{hasM && st.ok != null ? `${st.ok}/${st.total}` : '—'}</td>
                      <td className="num">{hasM && st.low != null ? st.low : '—'}</td>
                      <td className="num">{hasM && st.high != null ? st.high : '—'}</td>
                      <td className="muted small">
                        {c.creado_por || '—'}<br />{c.creado_en || ''}
                        {hasM && <><br />muestreó: {c.muestreo.creado_por || '—'}</>}
                      </td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const sheetFrom = (XLSX, rows, header) => {
  const ws = rows.length
    ? XLSX.utils.json_to_sheet(rows, { header })
    : XLSX.utils.aoa_to_sheet([header]);
  ws['!cols'] = header.map((h) => ({ wch: Math.min(30, Math.max(10, String(h).length + 2)) }));
  return ws;
};

export default function Consulta() {
  const [fecha, setFecha] = useState(today());
  const [lineaId, setLineaId] = useState('');
  const [lineas, setLineas] = useState([]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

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
    setBusy(true); setErr(''); setOk('');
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

  const exportarExcel = async () => {
    if (!data) return;
    setBusy(true); setErr(''); setOk('');
    try {
      const XLSX = await import('xlsx');

      const headerGeneral = ['Fecha', 'Línea', 'Formato', 'Turno', 'Programa ID', 'Controlador', 'Peso objetivo', 'Peso mínimo', 'Peso máximo', 'Creado por'];
      const general = data.programas.map((p) => ({
        Fecha: data.fecha,
        Línea: data.linea.codigo,
        Formato: p.formato,
        Turno: p.turno,
        'Programa ID': p.id,
        Controlador: p.calibracion?.controlador || '',
        'Peso objetivo': p.calibracion?.peso_objetivo ?? '',
        'Peso mínimo': p.calibracion?.peso_min ?? '',
        'Peso máximo': p.calibracion?.peso_max ?? '',
        'Creado por': p.creado_por || '',
      }));

      const headerCfg = [
        'Fecha', 'Línea', 'Formato', 'Turno', 'Controlador', 'Peso objetivo', 'Peso mínimo', 'Peso máximo',
        'Pesómetro', 'Tipo', 'Confirmado', 'Vibrado fino', 'Vibrado rápido', 'Fusión automática',
        'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10',
        'Promedio', 'En rango', 'Total muestreos', 'Bajos', 'Altos',
        'Muestreó por', 'Fecha muestreo', 'Registró configuración', 'Fecha configuración',
      ];
      const filas = [];
      for (const p of data.programas) {
        const cal = p.calibracion;
        for (const pm of p.pesometros) {
          for (const c of pm.configs) {
            const vals = c.muestreo?.valores || [];
            const st = calcStats(vals, cal?.peso_min ?? null, cal?.peso_max ?? null);
            const row = {
              Fecha: data.fecha,
              Línea: data.linea.codigo,
              Formato: p.formato,
              Turno: p.turno,
              Controlador: cal?.controlador || '',
              'Peso objetivo': cal?.peso_objetivo ?? '',
              'Peso mínimo': cal?.peso_min ?? '',
              'Peso máximo': cal?.peso_max ?? '',
              Pesómetro: pm.codigo,
              Tipo: c.tipo === 'correccion' ? 'Corrección' : 'Inicial',
              Confirmado: c.confirmado ? 'Sí' : 'No',
              'Vibrado fino': c.vibrado_fino ?? '',
              'Vibrado rápido': c.vibrado_rapido ?? '',
              'Fusión automática': c.fusion_auto ?? '',
              Promedio: c.muestreo && st.prom != null ? Math.round(st.prom * 100) / 100 : '',
              'En rango': c.muestreo && st.ok != null ? st.ok : '',
              'Total muestreos': c.muestreo ? st.total : '',
              Bajos: c.muestreo && st.low != null ? st.low : '',
              Altos: c.muestreo && st.high != null ? st.high : '',
              'Muestreó por': c.muestreo?.creado_por || '',
              'Fecha muestreo': c.muestreo?.creado_en || '',
              'Registró configuración': c.creado_por || '',
              'Fecha configuración': c.creado_en || '',
            };
            for (let i = 0; i < 10; i++) row['M' + (i + 1)] = toNum(vals[i]) ?? '';
            filas.push(row);
          }
        }
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheetFrom(XLSX, general, headerGeneral), 'Datos generales');
      XLSX.utils.book_append_sheet(wb, sheetFrom(XLSX, filas, headerCfg), 'Configuraciones y muestreos');

      const safe = `${data.linea.codigo}_${data.fecha}`.replace(/[^\w\-]+/g, '_');
      XLSX.writeFile(wb, `Consulta_${safe}.xlsx`);
      setOk(`Excel descargado (${data.programas.length} formato(s), ${filas.length} configuración(es)) ✓`);
    } catch (e) {
      setErr('No se pudo generar el Excel: ' + e.message);
    } finally {
      setBusy(false);
    }
  };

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
          <div className="cons-filter-actions">
            <button type="button" onClick={() => consultar()} disabled={busy || !fecha || !lineaId}>
              {busy ? 'Consultando…' : '↻ Actualizar'}
            </button>
            <button type="button" className="btn-ok" onClick={exportarExcel} disabled={busy || !data}>
              ⬇ Descargar Excel
            </button>
          </div>
        </div>
      </div>

      {err && <div className="msg err">{err}</div>}
      {ok && <div className="msg ok">{ok}</div>}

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
