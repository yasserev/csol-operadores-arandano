'use client';
import { Fragment, useEffect, useState, useRef, useMemo } from 'react';
import * as echarts from 'echarts';
import { api } from '../../lib/client';

const QS = (f, extra = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (v === null || v === undefined) continue;
    if (typeof v !== 'string' || v !== '') p.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p.toString();
};

function Chart({ option, height = 330 }) {
  const ref = useRef(null);
  const instRef = useRef(null);
  useEffect(() => {
    const inst = echarts.init(ref.current);
    instRef.current = inst;
    if (typeof window !== 'undefined') { // registro para depuración/verificación
      window.__echarts_instances = window.__echarts_instances || [];
      window.__echarts_instances.push(inst);
    }
    const ro = new ResizeObserver(() => inst.resize());
    ro.observe(ref.current);
    return () => { ro.disconnect(); inst.dispose(); };
  }, []);
  useEffect(() => { if (instRef.current && option) instRef.current.setOption(option, true); }, [option]);
  return <div ref={ref} style={{ width: '100%', height }} />;
}

const AXIS = ['fecha', 'hora', 'turno', 'linea', 'formato', 'pesometro', 'tipo'];

function MultiSelect({ options, value, onChange, placeholder }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const label = value.length ? value.join(', ') : placeholder;
  return (
    <div className="multiselect" ref={ref}>
      <button type="button" className="ms-btn" onClick={() => setOpen(!open)}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label} {value.length > 1 && <span className="muted">({value.length})</span>}
        </span>
        <span style={{ opacity: .6 }}>▾</span>
      </button>
      {open && (
        <div className="ms-panel">
          {options.map((op) => (
            <label key={op} className="ms-item">
              <input type="checkbox" checked={value.includes(op)}
                onChange={(e) => onChange(e.target.checked ? [...value, op] : value.filter((v) => v !== op))} />
              {op}
            </label>
          ))}
          {value.length > 0 && <div style={{ padding: '4px 8px' }}><button type="button" className="btn-outline" style={{ fontSize: '.75rem', padding: '4px 8px' }} onClick={() => onChange([])}>Quitar todos</button></div>}
        </div>
      )}
    </div>
  );
}

const EMPTY_FILTERS = { fecha_desde: '', fecha_hasta: '', semana: '', turno: '', linea: '', formatos: [], pesometro: '', tipo: '', controlador: '' };

export default function Reportes() {
  const [filtersData, setFiltersData] = useState(null);
  const [f, setF] = useState(EMPTY_FILTERS);
  const [kpis, setKpis] = useState(null);
  const [panels, setPanels] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // tabla de muestreos
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState('fecha');
  const [sortOrder, setSortOrder] = useState('desc');
  const [samples, setSamples] = useState(null);
  const [openRow, setOpenRow] = useState(null);
  // evolución
  const [evUnit, setEvUnit] = useState('day');
  const [evPesom, setEvPesom] = useState('');
  const [showFilters, setShowFilters] = useState(true);

  useEffect(() => {
    api('/api/reportes?type=filters').then(setFiltersData).catch(e => setErr(e.message));
  }, []);

  const query = QS(f);

  const loadAll = async () => {
    setBusy(true); setErr('');
    try {
      const qs = QS(f);
      const [kps] = await Promise.all([api('/api/reportes?type=kpis&' + qs)]);
      setKpis(kps);
      loadPanel('scatter', '/api/reportes?type=scatter&max_points=3500&' + qs);
      loadPanel('distribution', '/api/reportes?type=distribution&' + qs);
      loadPanel('control', '/api/reportes?type=control&max_samples=150&' + qs);
      loadPanel('lines', '/api/reportes?type=lines&' + qs);
      loadPanel('pesometro', '/api/reportes?type=pesometro&' + qs);
      setPage(1);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const loadPanel = async (key, url) => {
    try { const d = await api(url); setPanels((o) => ({ ...o, [key]: d })); }
    catch (e) { setErr(e.message); }
  };

  useEffect(() => {
    if (!f) return;
    loadAll(); // cargas iniciales al abrir el dashboard
  }, []);

  useEffect(() => {
    if (!kpis) return;
    const qs = QS(f);
    api('/api/reportes?type=samples&page=' + page + '&page_size=20&sort_by=' + sortBy + '&sort_order=' + sortOrder + '&' + qs)
      .then(setSamples).catch(e => setErr(e.message));
  }, [kpis, page, sortBy, sortOrder]);

  useEffect(() => {
    if (!kpis) return;
    const qs = QS(f);
    loadPanel('evolution', '/api/reportes?type=evolution&time_unit=' + evUnit + '&evolution_pesometro=' + encodeURIComponent(evPesom) + '&' + qs);
  }, [kpis, evUnit, evPesom]);

  const fmtDay = (v) => {
    const d = new Date(v);
    return isNaN(d) ? v : d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' });
  };

  // ---------- Opciones de gráficos (memo para refs estables) ----------
  const scatterOpt = useMemo(() => {
    const d = panels.scatter;
    if (!d || !d.points?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    const byStatus = { in_spec: [], underweight: [], overweight: [] };
    d.points.forEach(p => byStatus[p.status].push([p.x, p.y, p]));
    return {
      grid: { left: 60, right: 24, top: 40, bottom: 44 },
      tooltip: { formatter: (c) => `${c.data[2].date} · ${c.data[2].linea} · P${c.data[2].pesometro}<br/>${c.data[2].t}: <b>${c.data[1]}</b> g<br/>rango: ${c.data[2].min} – ${c.data[2].max} g` },
      legend: { top: 8, textStyle: { fontSize: 11 } },
      xAxis: { type: 'value', name: 'clamshell (orden de pesaje)', nameLocation: 'middle', nameGap: 26, nameTextStyle: { fontSize: 10 }, splitLine: { show: false } },
      yAxis: { type: 'value', name: 'peso (g)', scale: true, splitLine: { show: true, lineStyle: { color: '#eef2f7' } } },
      series: [
        { name: 'En rango', type: 'scatter', symbolSize: 4, itemStyle: { color: '#16a34a', opacity: .75 }, data: byStatus.in_spec },
        { name: 'Bajo mínimo', type: 'scatter', symbolSize: 5, itemStyle: { color: '#dc2626', opacity: .8 }, data: byStatus.underweight },
        { name: 'Sobre máximo', type: 'scatter', symbolSize: 5, itemStyle: { color: '#d97706', opacity: .8 }, data: byStatus.overweight },
        ...(d.usl ? [{ type: 'line', data: [[0, d.usl], [d.points.length, d.usl]], symbol: 'none', lineStyle: { color: '#dc2626', type: 'dashed', width: 1 }, silent: true, name: 'USL', tooltip: { show: false } }] : []),
        ...(d.lsl ? [{ type: 'line', data: [[0, d.lsl], [d.points.length, d.lsl]], symbol: 'none', lineStyle: { color: '#d97706', type: 'dashed', width: 1 }, silent: true, name: 'LSL', tooltip: { show: false } }] : []),
        ...(d.target ? [{ type: 'line', data: [[0, d.target], [d.points.length, d.target]], symbol: 'none', lineStyle: { color: '#3b5bdb', type: 'dotted', width: 1.5 }, silent: true, name: 'Objetivo', tooltip: { show: false } }] : []),
      ],
    };
  }, [panels.scatter]);

  const nearestBin = (bins, v) => bins.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), bins[0]);

  const distOpt = useMemo(() => {
    const d = panels.distribution;
    if (!d || !d.bins?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 60, right: 24, top: 40, bottom: 44 },
      tooltip: { trigger: 'axis' },
      legend: { top: 8, textStyle: { fontSize: 11 }, data: ['Frecuencia', { name: `Gauss (μ=${d.mu}, σ=${d.sigma})`, icon: 'path://M0 7 h36 v2.5 h-36 z' }] },
      xAxis: { type: 'category', data: d.bins, name: 'peso (g)', nameLocation: 'middle', nameGap: 26, nameTextStyle: { fontSize: 10 }, axisLabel: { fontSize: 9 } },
      yAxis: { type: 'value', name: 'frecuencia', splitLine: { lineStyle: { color: '#eef2f7' } } },
      series: (() => {
        const lo = nearestBin(d.bins, d.lsl), hi = nearestBin(d.bins, d.usl);
        return [
          // barras en el canvas base (zlevel 0)
          { name: 'Frecuencia', type: 'bar', data: d.counts, barCategoryGap: '10%', itemStyle: { color: '#3b5bdb' } },
          { name: `Gauss (μ=${d.mu}, σ=${d.sigma})`, type: 'line', zlevel: 2, data: d.normal_curve, smooth: true, symbol: 'none', showSymbol: false, itemStyle: { color: '#f97316' }, lineStyle: { color: '#f97316', width: 2.5 },
            // región sombreada en SU PROPIA capa (zlevel 1): sobre las barras, bajo la campana
            markArea: d.lsl && d.usl ? {
              zlevel: 1,
              silent: true,
              itemStyle: { color: 'rgba(22,163,74,.16)' },
              label: { show: true, position: 'insideTop', fontSize: 10, color: '#16a34a', formatter: 'Rango conforme' },
              data: [[{ xAxis: String(lo) }, { xAxis: String(hi) }]],
            } : undefined,
            markLine: { zlevel: 2, symbol: 'none', silent: true, label: { fontSize: 10 }, lineStyle: { type: 'dashed' }, data: [
              ...(d.lsl ? [{ xAxis: d.lsl, lineStyle: { color: '#d97706' }, label: { formatter: 'Mín ' + d.lsl } }] : []),
              ...(d.usl ? [{ xAxis: d.usl, lineStyle: { color: '#dc2626' }, label: { formatter: 'Máx ' + d.usl } }] : []),
            ] } },
        ];
      })(),
    };
  }, [panels.distribution]);

  const controlOpt = useMemo(() => {
    const d = panels.control;
    if (!d || !d.samples?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 60, right: 24, top: 48, bottom: 44 },
      tooltip: { formatter: (c) => `${c.data.label}<br/>promedio: <b>${c.data[1]}</b> g` },
      legend: { top: 8, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: d.samples.map(s => s.label), axisLabel: { fontSize: 9 } },
      yAxis: { type: 'value', name: 'promedio (g)', scale: true, splitLine: { lineStyle: { color: '#eef2f7' } } },
      series: [
        { name: 'Media muestra (X̄)', type: 'line', data: d.samples.map(s => s.mean), symbol: 'circle', symbolSize: 6,
          itemStyle: { color: '#3b5bdb' }, markLine: { symbol: 'none', silent: true, label: { fontSize: 10 }, data: [
            { yAxis: d.grand_mean, label: { formatter: 'X̄ ' + d.grand_mean }, lineStyle: { color: '#16a34a' } },
            { yAxis: d.ucl, label: { formatter: 'UCL ' + d.ucl }, lineStyle: { color: '#dc2626', type: 'dashed' } },
            ...(d.lcl > 0 ? [{ yAxis: d.lcl, label: { formatter: 'LCL ' + d.lcl }, lineStyle: { color: '#dc2626', type: 'dashed' } }] : []),
          ] } },
        ...(d.lcl > 0 || d.ucl > 0 ? [{ name: 'Fuera de control', type: 'scatter', symbolSize: 9, itemStyle: { color: '#dc2626' },
          data: d.samples.map((s, i) => s.out_of_control ? [i, s.mean] : [i, null]).filter(x => x[1] != null) }] : []),
      ],
    };
  }, [panels.control]);

  const boxOpt = useMemo(() => {
    const d = panels.lines;
    if (!d || !d.lines?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 60, right: 24, top: 32, bottom: 44 },
      tooltip: { confine: true, formatter: (c) => {
        const v = c.data;
        return `<b>${c.name}</b><br/>máx: ${v[4]} · Q3: ${v[3]}<br/>mediana: <b>${v[2]}</b><br/>Q1: ${v[1]} · mín: ${v[0]}`;
      } },
      xAxis: { type: 'category', data: d.lines, axisLabel: { fontSize: 10 } },
      yAxis: { type: 'value', name: 'peso (g)', scale: true, splitLine: { lineStyle: { color: '#eef2f7' } } },
      series: [{ name: 'Distribución', type: 'boxplot', data: d.boxplot_data, itemStyle: { color: '#3b71d833', borderColor: '#3b5bdb' } }],
    };
  }, [panels.lines]);

  const compOpt = useMemo(() => {
    const d = panels.lines;
    if (!d || !d.compliance?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 50, right: 24, top: 40, bottom: 44 },
      tooltip: { trigger: 'axis', confine: true },
      legend: { top: 6, textStyle: { fontSize: 10 } },
      xAxis: { type: 'category', data: d.compliance.map(c => c.linea || c.line), axisLabel: { fontSize: 10 } },
      yAxis: { type: 'value', max: 100, name: '%', axisLabel: { formatter: '{value}%' }, splitLine: { lineStyle: { color: '#eef2f7' } } },
      series: [
        { name: 'En rango', type: 'bar', stack: 'c', data: d.compliance.map(c => c.pct_in), itemStyle: { color: '#16a34a' } },
        { name: 'Bajo mín', type: 'bar', stack: 'c', data: d.compliance.map(c => c.pct_under), itemStyle: { color: '#dc2626' } },
        { name: 'Sobre máx', type: 'bar', stack: 'c', data: d.compliance.map(c => c.pct_over), itemStyle: { color: '#d97706' } },
      ],
    };
  }, [panels.lines]);

  const pesOpt = useMemo(() => {
    const d = panels.pesometro;
    if (!d || !d.pesometros?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 60, right: 24, top: 48, bottom: 44 },
      tooltip: { trigger: 'axis', confine: true, formatter: (ps) => ps.map(p => `${p.marker}${p.seriesName}: <b>${p.value}%</b>`).join('<br/>') },
      legend: { top: 8, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: d.pesometros.map(t => `P${t.pesometro}`), axisLabel: { fontSize: 10 } },
      yAxis: { type: 'value', name: '% del objetivo', scale: true, splitLine: { lineStyle: { color: '#eef2f7' } }, axisLabel: { formatter: '{value}%' } },
      series: [
        { name: 'Mínimo (rango)', type: 'bar', data: d.pesometros.map(t => t.pct_minimo), itemStyle: { color: '#d97706' } },
        { name: 'Máximo (rango)', type: 'bar', data: d.pesometros.map(t => t.pct_maximo), itemStyle: { color: '#94a3b8' } },
        { name: 'Real (prom. muestreos)', type: 'bar', data: d.pesometros.map(t => t.pct_real), itemStyle: { color: '#3b5bdb' } },
      ],
    };
  }, [panels.pesometro]);

  const evoluOpt = useMemo(() => {
    const d = panels.evolution;
    if (!d || !d.series?.length) return { title: { text: 'Sin datos', left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontWeight: 400 } } };
    return {
      grid: { left: 60, right: 24, top: 48, bottom: 44 },
      tooltip: { trigger: 'axis', confine: true, formatter: (ps) => {
        const evo = d.series[ps[0].dataIndex];
        return `<b>${ps[0].name}</b> · ${evo.n_muestreos} muestreos<br/>` + ps.map(p => `${p.marker}${p.seriesName}: <b>${p.value}%</b>`).join('<br/>') + `<br/>${evo.signal}`;
      } },
      legend: { top: 8, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: d.series.map(s => evUnit === 'day' ? fmtDay(s.periodo) : s.periodo), axisLabel: { fontSize: 9 } },
      yAxis: { type: 'value', name: '% del objetivo', scale: true, splitLine: { lineStyle: { color: '#eef2f7' } }, axisLabel: { formatter: '{value}%' } },
      series: [
        { name: 'Real', type: 'line', data: d.series.map(s => s.pct_real), symbol: 'circle', symbolSize: 6, itemStyle: { color: '#3b5bdb' },
          markArea: { silent: true, itemStyle: { color: 'rgba(22,163,74,.07)' }, data: [[
            { yAxis: Math.min(...d.series.map(s => s.pct_minimo)) || d.global_pct_minimo },
            { yAxis: Math.max(...d.series.map(s => s.pct_maximo)) || d.global_pct_maximo },
          ]] } },
        { name: 'Mínimo', type: 'line', data: d.series.map(s => s.pct_minimo), symbol: 'none', lineStyle: { type: 'dashed', color: '#d97706', width: 1 } },
        { name: 'Máximo', type: 'line', data: d.series.map(s => s.pct_maximo), symbol: 'none', lineStyle: { type: 'dashed', color: '#dc2626', width: 1 } },
      ],
    };
  }, [panels.evolution, evUnit]);

  if (err) {
    return (
      <div className="rep-wrap">
        <h1>Dashboard de Calibrados</h1>
        <div className="msg err">{err}</div>
        <button className="btn-outline" onClick={() => location.reload()}>Reintentar</button>
      </div>
    );
  }

  const rangeTxt = filtersData?.date_range?.min ? `${fmtDay(filtersData.date_range.min)} → ${fmtDay(filtersData.date_range.max)}` : 'sin muestreos aún';

  return (
    <div className="rep-wrap">
      <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Dashboard · Desviación de los Muestreos del Calibrado</h1>
        <div className="pillbar" style={{ flex: 'none' }}>
          <button className={'btn-outline' + (showFilters ? ' on' : '')} onClick={() => setShowFilters(!showFilters)} title={showFilters ? 'Ocultar filtros y ampliar gráficos' : 'Mostrar filtros'}>
            {showFilters ? '☰ Ocultar filtros' : '☰ Mostrar filtros'}
          </button>
          <button className="btn-outline" onClick={loadAll} disabled={busy}>{busy ? 'Actualizando…' : '↻ Actualizar'}</button>
        </div>
      </div>
      <div className="muted" style={{ margin: '4px 0 12px' }}>
        Datos: {filtersData?.total_registros ?? '—'} rondas de muestreo · rango disponible: {rangeTxt}
      </div>

      <div className={'rep-side' + (showFilters ? '' : ' rep-hide')}>
        <aside className="card rep-filters">
          <h2 style={{ marginTop: 0 }}>Filtros</h2>
          <label>Semana ISO</label>
          <select value={f.semana} onChange={(e) => setF({ ...f, semana: e.target.value })}>
            <option value="">Todas</option>
            {filtersData?.semanas?.map((s) => <option key={s.semana} value={s.semana}>{s.label}</option>)}
          </select>
          <label>Fecha desde</label>
          <input type="date" value={f.fecha_desde} onChange={(e) => setF({ ...f, fecha_desde: e.target.value })} />
          <label>Fecha hasta</label>
          <input type="date" value={f.fecha_hasta} onChange={(e) => setF({ ...f, fecha_hasta: e.target.value })} />
          <label>Turno</label>
          <select value={f.turno} onChange={(e) => setF({ ...f, turno: e.target.value })}>
            <option value="">Todos</option>
            {filtersData?.turnos?.map((t) => <option key={t}>{t}</option>)}
          </select>
          <label>Línea</label>
          <select value={f.linea} onChange={(e) => setF({ ...f, linea: e.target.value })}>
            <option value="">Todas</option>
            {filtersData?.lineas?.map((t) => <option key={t}>{t}</option>)}
          </select>
          <label>Formato (varios)</label>
          <MultiSelect placeholder="Seleccione uno o varios formatos" options={filtersData?.formatos || []} value={f.formatos} onChange={(v) => setF({ ...f, formatos: v })} />
          <label>Pesómetro</label>
          <select value={f.pesometro} onChange={(e) => setF({ ...f, pesometro: e.target.value })}>
            <option value="">Todos</option>
            {filtersData?.pesometros?.map((t) => <option key={t}>{t}</option>)}
          </select>
          <label>Tipo de configuración</label>
          <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
            <option value="">Todos</option>
            {filtersData?.tipos?.map((t) => <option key={t} value={t}>{t === 'inicial' ? 'Inicial' : 'Corrección'}</option>)}
          </select>
          <label>Controlador</label>
          <select value={f.controlador} onChange={(e) => setF({ ...f, controlador: e.target.value })}>
            <option value="">Todos</option>
            {filtersData?.controladores?.map((t) => <option key={t}>{t}</option>)}
          </select>
          <div className="pagination">
            <button onClick={loadAll} disabled={busy}>Aplicar filtros</button>
            <button className="btn-outline" onClick={() => setF(EMPTY_FILTERS)}>Limpiar</button>
          </div>
        </aside>

        <main className="rep-main">
          {err && <div className="msg err">{err}</div>}

          {/* KPIs */}
          <div className="kpis">
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-blue">📋</span> Muestreos Realizados</div>
              <div className="kpi-value">{kpis?.total_muestreos ?? '—'}</div>
              <div className="kpi-footer">{kpis?.total_clamshells ?? 0} clamshells pesados</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-indigo">⚖️</span> Peso Promedio</div>
              <div className="kpi-value">{kpis?.peso_promedio ?? '—'} <span style={{ fontSize: '.9rem' }}>g</span></div>
              <div className="kpi-footer">Límites: Min {kpis?.peso_min_promedio ?? 0} g · Max {kpis?.peso_max_promedio ?? 0} g (objetivo ~{kpis?.objetivo_promedio ?? 0} g) · σ {kpis?.desv_estandar ?? 0}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-green">✅</span> % En Rango</div>
              <div className="kpi-value value-green">{kpis?.pct_en_rango ?? '—'}%</div>
              <div className="kpi-bar"><div style={{ width: (kpis?.pct_en_rango || 0) + '%', background: 'var(--green)' }} /></div>
              <div className="kpi-footer">{kpis?.count_en_rango ?? 0} unidades dentro</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-red">⬇️</span> % Bajo Peso (&lt; Mínimo)</div>
              <div className="kpi-value value-red">{kpis?.pct_bajo_peso ?? '—'}%</div>
              <div className="kpi-footer"><span className="tag bad">Riesgo comercial</span> {kpis?.count_bajo_peso ?? 0} unidades</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-amber">⬆️</span> % Sobrepeso</div>
              <div className="kpi-value value-amber">{kpis?.pct_sobrepeso ?? '—'}%</div>
              <div className="kpi-footer">+{kpis?.giveaway_promedio_g ?? 0} g exceso / unidad · total {kpis?.giveaway_total_g ?? 0} g</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title"><span className="kpi-icon icon-cyan">🎯</span> Capacidad Proceso</div>
              <div className="kpi-value">{kpis?.cpk ?? '—'} <span style={{ fontSize: '.9rem' }}>Cpk</span></div>
              <div className="kpi-footer">Cp: {kpis?.cp ?? 0} · <b>{kpis?.cpk_status ?? 'Evaluando'}</b></div>
            </div>
          </div>

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Control de Pesos por Pesómetro: Rango Operativo (Mín/Máx) vs Peso Real</h3>
              <span className="panel-sub">{panels.pesometro?.total_pesometros ?? 0} pesómetros · {panels.pesometro?.total_muestreos ?? 0} muestreos</span>
            </div>
            <Chart option={pesOpt} height={340} />
            {panels.pesometro?.pesometros?.length > 0 && (
              <table style={{ marginTop: 8 }}>
                <thead><tr><th>Pesómetro</th><th>Muestreos</th><th>Mín %</th><th>Real %</th><th>Máx %</th><th>Estado</th></tr></thead>
                <tbody>
                  {panels.pesometro.pesometros.map((t) => (
                    <tr key={t.pesometro}>
                      <td>P{t.pesometro}</td><td>{t.n_muestreos}</td>
                      <td>{t.pct_minimo}%</td><td><b>{t.pct_real}%</b></td><td>{t.pct_maximo}%</td>
                      <td><span className={`tag ${t.status === 'in_range' ? 'ok' : 'bad'}`}>{t.signal}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Evolución Temporal por Pesómetro: Banda de Tolerancia vs Peso Real</h3>
              <div className="pillbar">
                <select style={{ width: 'auto', fontSize: '.8rem', padding: '4px 8px' }} value={evPesom} onChange={(e) => setEvPesom(e.target.value)}>
                  <option value="">Auto (más muestreado)</option>
                  {panels.pesometro?.pesometros?.map((t) => <option key={t.pesometro} value={t.pesometro}>P{t.pesometro}</option>)}
                </select>
                {['day', 'week', 'month'].map((u) => (
                  <button key={u} className={'chip' + (evUnit === u ? ' on' : '')} onClick={() => setEvUnit(u)}>
                    {u === 'day' ? 'Día' : u === 'week' ? 'Semana' : 'Mes'}
                  </button>
                ))}
              </div>
            </div>
            <div className="panel-sub" style={{ color: 'var(--muted)' }}>
              {panels.evolution?.pesometro ? <>Pesómetro: <b>P{panels.evolution.pesometro}</b> · Global: Min {panels.evolution.global_pct_minimo}% / Real <b>{panels.evolution.global_pct_real}%</b> / Max {panels.evolution.global_pct_maximo}%</> : '—'}
            </div>
            <Chart option={evoluOpt} height={360} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Dispersión de Muestreos Individuales (M1 a M10)</h3>
              <span className="panel-sub">{panels.scatter?.total_points ?? 0} pesos medidos · mostrando {panels.scatter?.points?.length ?? 0}</span>
            </div>
            <Chart option={scatterOpt} height={380} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Distribución de Frecuencia & Campana de Gauss</h3>
              {panels.distribution && panels.distribution.total > 0 && <span className="panel-sub">{panels.distribution.total} clamshells · μ={panels.distribution.mu} · σ={panels.distribution.sigma}</span>}
            </div>
            <Chart option={distOpt} height={340} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Carta de Control Estadístico de Medias (Carta X̄)</h3>
              {panels.control?.samples?.length > 0 && <span className="panel-sub">X̄={panels.control.grand_mean} · UCL={panels.control.ucl} · LCL={panels.control.lcl}</span>}
            </div>
            <Chart option={controlOpt} height={340} />
          </section>

          <div className="rep-det" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14 }}>
            <section className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head"><h3 className="panel-title">Dispersión y Centrado por Línea (Box Plot)</h3></div>
              <Chart option={boxOpt} height={320} />
            </section>
            <section className="panel" style={{ marginBottom: 14 }}>
              <div className="panel-head"><h3 className="panel-title">% Cumplimiento y Desviación por Línea</h3></div>
              <Chart option={compOpt} height={320} />
            </section>
          </div>

          {/* Registro detallado */}
          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Registro Detallado de Muestreos</h3>
              <div className="pillbar">
                <select style={{ width: 'auto', fontSize: '.8rem', padding: '4px 8px' }} value={sortBy} onChange={(e) => { setSortBy(e.target.value); setPage(1); }}>
                  {AXIS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <button className={'chip' + (sortOrder === 'asc' ? ' on' : '')} onClick={() => { setSortOrder('asc'); setPage(1); }}>↑</button>
                <button className={'chip' + (sortOrder === 'desc' ? ' on' : '')} onClick={() => { setSortOrder('desc'); setPage(1); }}>↓</button>
                <a href={'/api/reportes?type=export&' + query} download><button className="btn-ok">⬇ Exportar CSV</button></a>
              </div>
            </div>
            {!samples ? <div className="muted">Cargando…</div> : samples.items.length === 0 ? (
              <div className="muted">Sin muestreos para los filtros aplicados.</div>
            ) : (
              <>
                <div className="muted">Página {samples.page} de {samples.total_pages} · {samples.total_records} rondas</div>
                <div style={{ overflowX: 'auto' }}>
                  <table>
                    <thead><tr>
                      <th>ID</th><th>Fecha</th><th>Hora</th><th>Turno</th><th>Línea</th><th>Formato</th>
                      <th>Pesómetro</th><th>Tipo</th><th>Min</th><th>Prom</th><th>Max</th><th>% OK</th><th>↓/⬆/✓</th>
                    </tr></thead>
                    <tbody>
                      {samples.items.map((s) => (
                        <Fragment key={s.id}>
                          <tr onClick={() => setOpenRow(openRow === s.id ? null : s.id)} style={{ cursor: 'pointer' }}>
                            <td>#{s.id}</td><td>{s.fecha}</td><td>{s.hora}</td><td>{s.turno}</td><td>{s.linea}</td>
                            <td>{s.formato}</td><td>P{s.pesometro}</td>
                            <td><span className="pill">{s.tipo === 'inicial' ? 'Inicial' : 'Corrección'}</span></td>
                            <td>{s.peso_min}g</td><td><b>{s.promedio ?? '—'}</b></td><td>{s.peso_max}g</td>
                            <td>{s.pct_compliance}%</td>
                            <td><span className="tag ok">{s.count_in}</span><span className="tag bad">{s.count_under}</span><span className="tag" style={{ background: 'rgba(217,119,6,.12)', color: '#b45309' }}>{s.count_over}</span></td>
                          </tr>
                          {openRow === s.id && (
                            <tr style={{ background: 'var(--bg)' }}>
                              <td colSpan={99}>
                                <div className="pillbar" style={{ paddingBottom: 8, flexWrap: 'wrap' }}>
                                  <span className="pill">Objetivo {s.objetivo} g</span>
                                  <span className="pill">{s.tipo === 'inicial' ? 'Configuración inicial' : 'Corrección'}</span>
                                  <span className="pill">Controlador: {s.controlador || '—'}</span>
                                  <span className="pill">{s.total_tested} clamshells · σ {s.std_dev}</span>
                                  <span className="pill">registró: {s.created_by}</span>
                                  {s.total_tested === 0 && <span className="pill" style={{ color: 'var(--red)' }}>sin pesos registrados en esta ronda</span>}
                                </div>
                                <div className="det-wts">
                                  {(s.valores_raw || []).map((w, i) => (
                                    w == null
                                      ? <span key={i} style={{ opacity: .35 }}>{i + 1}</span>
                                      : <span key={i} className={w < s.peso_min ? 'bad-l' : w > s.peso_max ? 'bad-h' : 'ok'}>{w}</span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="pagination">
                  <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(1)}>«</button>
                  <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
                  <span className="muted">{samples.page} / {samples.total_pages}</span>
                  <button className="btn-outline" disabled={page >= samples.total_pages} onClick={() => setPage(page + 1)}>›</button>
                  <button className="btn-outline" disabled={page >= samples.total_pages} onClick={() => setPage(samples.total_pages)}>»</button>
                </div>
              </>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
