export const dynamic = 'force-dynamic';
import { q } from '../../../lib/db';
import { withApi, params } from '../../../lib/api';
import { getSessionUser, requireRole } from '../../../lib/session';
import { NextResponse } from 'next/server';

// Dashboard de reportes: desviación de los muestreos de clamshells que registra el operador
// en el calibrado de cada pesómetro, contra el rango de referencia del calibrado
// (peso_min / peso_max) y su peso objetivo.
// Tipos (query ?type=): filters, kpis, scatter, distribution, control, lines,
// pesometro, evolution, samples, export

const BASE_SQL = `
  SELECT mc.id, mc.valores, mc.created_by,
         to_char(mc.created_at, 'HH24:MI') AS hora,
         to_char(pr.fecha, 'YYYY-MM-DD') AS fecha, pr.turno,
         l.codigo AS linea, f.nombre AS formato,
         pm.codigo AS pesometro,
         c.tipo,
         ctl.nombre AS controlador,
         COALESCE(mc.pesomin, cal.peso_min, 0)::float8 AS peso_min,
         COALESCE(mc.pesomax, cal.peso_max, 0)::float8 AS peso_max,
         COALESCE(cal.peso_objetivo, 0)::float8 AS objetivo
  FROM muestreos_calibracion mc
  JOIN config_pesometro c ON c.id = mc.config_pesometro_id
  JOIN calibraciones cal ON cal.id = c.calibracion_id
  JOIN programas pr ON pr.id = cal.programa_id
  JOIN lineas l ON l.id = pr.linea_id
  JOIN formatos f ON f.id = pr.formato_id
  JOIN pesometros pm ON pm.id = c.pesometro_id
  LEFT JOIN controladores ctl ON ctl.id = cal.controlador_id
`;

function buildWhere(f) {
  const cond = [], p = [];
  const add = (c, v) => { cond.push(c); p.push(v); };
  if (f.fecha_desde) add(`pr.fecha >= $${p.length + 1}`, f.fecha_desde);
  if (f.fecha_hasta) add(`pr.fecha <= $${p.length + 1}`, f.fecha_hasta);
  if (f.semana) add(`to_char(pr.fecha, 'IYYY-IW') = $${p.length + 1}`, f.semana);
  if (f.turno) add(`pr.turno = $${p.length + 1}`, f.turno);
  if (f.linea) add(`l.codigo = $${p.length + 1}`, f.linea);
  if (f.pesometro) add(`pm.codigo = $${p.length + 1}`, f.pesometro);
  if (f.tipo) add(`c.tipo = $${p.length + 1}`, f.tipo);
  if (f.controlador) add(`ctl.nombre = $${p.length + 1}`, f.controlador);
  if (f.formatos && f.formatos.length) add(`f.nombre = ANY($${p.length + 1})`, f.formatos);
  return { sql: cond.length ? '(' + cond.join(' AND ') + ')' : 'TRUE', params: p };
}

const percentile = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const k = (s.length - 1) * (p / 100);
  const lo = Math.floor(k), hi = Math.ceil(k);
  return lo === hi ? s[lo] : s[lo] + (k - lo) * (s[hi] - s[lo]);
};
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const std = (arr) => {
  if (arr.length < 2) return 0;
  const mu = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - mu) ** 2, 0) / (arr.length - 1));
};

// normaliza cada ronda: pesos válidos, promedio y clasificación por peso
function hydrate(rows) {
  return rows.map((r) => {
    const vals = Array.isArray(r.valores) ? r.valores : JSON.parse(r.valores || '[]');
    const pesos = vals.filter((v) => typeof v === 'number' && v > 0);
    const promedio = pesos.length ? mean(pesos) : null;
    const under = r.peso_min > 0 ? pesos.filter((w) => w < r.peso_min).length : 0;
    const over = r.peso_max > 0 ? pesos.filter((w) => w > r.peso_max).length : 0;
    const sig = (r.objetivo > 0 && promedio != null) ? ((promedio - r.objetivo) / r.objetivo) * 100 : null;
    return { ...r, pesos, promedio, count_under: under, count_over: over, count_in: pesos.length - under - over, sobrepeso_pct: sig };
  });
}

function getFilters(qsp) {
  const f = {
    fecha_desde: (qsp.get('fecha_desde') || '').slice(0, 10),
    fecha_hasta: (qsp.get('fecha_hasta') || '').slice(0, 10),
    semana: qsp.get('semana') || '',
    turno: qsp.get('turno') || '',
    linea: qsp.get('linea') || '',
    pesometro: qsp.get('pesometro') || '',
    tipo: qsp.get('tipo') || '',
    controlador: qsp.get('controlador') || '',
  };
  f.formatos = (qsp.get('formatos') || '').split(',').map((x) => x.trim()).filter(Boolean);
  return f;
}

async function fetchRows(f, limit = null) {
  const { sql: whereSql, params: p } = buildWhere(f);
  let sql = BASE_SQL + ' WHERE ' + whereSql;
  sql += limit ? ` ORDER BY pr.fecha DESC, mc.created_at DESC LIMIT ${limit}` : ' ORDER BY pr.fecha ASC, mc.created_at ASC, mc.id ASC';
  const { rows } = await q(sql, p);
  return hydrate(rows);
}

function emptyKpis(total_muestreos = 0) {
  return {
    total_muestreos, total_clamshells: 0, peso_promedio: 0, desv_estandar: 0,
    peso_min_promedio: 0, peso_max_promedio: 0, objetivo_promedio: 0,
    pct_en_rango: 0, pct_bajo_peso: 0, pct_sobrepeso: 0,
    count_en_rango: 0, count_bajo_peso: 0, count_sobrepeso: 0,
    giveaway_total_g: 0, giveaway_promedio_g: 0, cp: 0, cpk: 0, cpk_status: 'Sin datos',
  };
}

function computeKpis(rows) {
  if (!rows.length) return emptyKpis();
  const pesos = [], mins = [], maxs = [], objs = [];
  let countIn = 0, countUnder = 0, countOver = 0, giveaway = 0;
  for (const r of rows) {
    pesos.push(...r.pesos);
    if (r.peso_min > 0) mins.push(r.peso_min);
    if (r.peso_max > 0) maxs.push(r.peso_max);
    if (r.objetivo > 0) objs.push(r.objetivo);
    countIn += r.count_in; countUnder += r.count_under; countOver += r.count_over;
    for (const w of r.pesos) if (r.peso_max > 0 && w > r.peso_max) giveaway += w - r.peso_max;
  }
  const total = pesos.length;
  if (!total) return emptyKpis(rows.length);
  const mu = mean(pesos), sigma = std(pesos);
  const lsl = mins.length ? percentile(mins, 50) : 0;
  const usl = maxs.length ? percentile(maxs, 50) : 0;
  let cp = 0, cpk = 0, cpkStatus = 'Incapaz';
  if (sigma > 0 && usl > lsl && lsl > 0) {
    cp = (usl - lsl) / (6 * sigma);
    const cpu = (usl - mu) / (3 * sigma), cpl = (mu - lsl) / (3 * sigma);
    cpk = Math.min(cpu, cpl);
    cpkStatus = cpk >= 1.33 ? 'Excelente (Capaz)' : cpk >= 1.0 ? 'Aceptable' : cpk >= 0.67 ? 'Bajo control marginal' : 'Incapaz (Alta dispersión)';
  } else if (sigma > 0 && usl > 0) {
    cpk = Math.max(0, (usl - mu) / (3 * sigma));
    cpkStatus = cpk >= 1.0 ? 'Aceptable (Límite superior)' : 'Incapaz';
  }
  if (!Number.isFinite(cp)) cp = 0;
  if (!Number.isFinite(cpk)) cpk = 0;
  const pct = (k) => Math.round((k / total) * 10000) / 100;
  return {
    total_muestreos: rows.length,
    total_clamshells: total,
    peso_promedio: Math.round(mu * 100) / 100,
    desv_estandar: Math.round(sigma * 100) / 100,
    peso_min_promedio: Math.round(lsl * 10) / 10,
    peso_max_promedio: Math.round(usl * 10) / 10,
    objetivo_promedio: objs.length ? Math.round(percentile(objs, 50) * 10) / 10 : 0,
    pct_en_rango: pct(countIn), pct_bajo_peso: pct(countUnder), pct_sobrepeso: pct(countOver),
    count_en_rango: countIn, count_bajo_peso: countUnder, count_sobrepeso: countOver,
    giveaway_total_g: Math.round(giveaway * 10) / 10,
    giveaway_promedio_g: Math.round((giveaway / total) * 100) / 100,
    cp: Math.round(cp * 100) / 100,
    cpk: Math.round(cpk * 100) / 100,
    cpk_status: cpkStatus,
  };
}

// Acumulado por pesómetro: nº de rondas, suma de objetivo/rango y de promedios reales.
function pesometroAcc(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!r.pesometro) continue;
    if (!map.has(r.pesometro)) map.set(r.pesometro, { pesometro: r.pesometro, n: 0, sObj: 0, sMin: 0, sMax: 0, sProm: 0, nProm: 0 });
    const acc = map.get(r.pesometro);
    acc.n++;
    if (r.objetivo > 0) acc.sObj += r.objetivo;
    if (r.peso_min > 0) acc.sMin += r.peso_min;
    if (r.peso_max > 0) acc.sMax += r.peso_max;
    if (r.promedio != null) { acc.sProm += r.promedio; acc.nProm++; }
  }
  return [...map.values()];
}

const r10 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : 0);

function techStatus(pct_min_raw, pct_max_raw, pct_real_raw) {
  if (pct_real_raw < pct_min_raw - 0.01) {
    const diff = r10(r10(pct_real_raw) - r10(pct_min_raw));
    return { status: 'under', diff_pct: diff, signal: `Bajo Mínimo (${diff > 0 ? '+' : ''}${diff}%)`, badge: `${diff > 0 ? '+' : ''}${diff}%` };
  }
  if (pct_real_raw > pct_max_raw + 0.01) {
    const diff = r10(r10(pct_real_raw) - r10(pct_max_raw));
    return { status: 'over', diff_pct: diff, signal: `Sobre Máximo (${diff > 0 ? '+' : ''}${diff}%)`, badge: `${diff > 0 ? '+' : ''}${diff}%` };
  }
  return { status: 'in_range', diff_pct: 0, signal: 'En Rango Conforme', badge: '✓ OK' };
}

export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const qsp = params(req);
  const type = qsp.get('type') || 'kpis';
  const f = getFilters(qsp);

  if (type === 'filters') {
    const { rows: rango } = await q(`SELECT MIN(pr.fecha)::text AS min, MAX(pr.fecha)::text AS max, COUNT(*)::int AS n
      FROM muestreos_calibracion mc
      JOIN config_pesometro c ON c.id = mc.config_pesometro_id
      JOIN calibraciones cal ON cal.id = c.calibracion_id
      JOIN programas pr ON pr.id = cal.programa_id`);
    const { rows: dim } = await q(`
      SELECT pr.turno, l.codigo AS linea, f.nombre AS formato, pm.codigo AS pesometro,
             c.tipo, ctl.nombre AS controlador
      FROM muestreos_calibracion mc
      JOIN config_pesometro c ON c.id = mc.config_pesometro_id
      JOIN calibraciones cal ON cal.id = c.calibracion_id
      JOIN programas pr ON pr.id = cal.programa_id
      JOIN lineas l ON l.id = pr.linea_id
      JOIN formatos f ON f.id = pr.formato_id
      JOIN pesometros pm ON pm.id = c.pesometro_id
      LEFT JOIN controladores ctl ON ctl.id = cal.controlador_id`);
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort();
    const { rows: semRows } = await q(`
      SELECT to_char(pr.fecha, 'IYYY-IW') AS sem, MIN(pr.fecha)::text AS desde, MAX(pr.fecha)::text AS hasta
      FROM muestreos_calibracion mc
      JOIN config_pesometro c ON c.id = mc.config_pesometro_id
      JOIN calibraciones cal ON cal.id = c.calibracion_id
      JOIN programas pr ON pr.id = cal.programa_id
      GROUP BY 1 ORDER BY 1 DESC`);
    const semanas = semRows.map((s) => ({
      semana: s.sem, fecha_desde: s.desde, fecha_hasta: s.hasta,
      label: `${s.sem} (${String(s.desde).slice(8, 10)}/${String(s.desde).slice(5, 7)} - ${String(s.hasta).slice(8, 10)}/${String(s.hasta).slice(5, 7)})`,
    }));
    return NextResponse.json({
      date_range: rango[0],
      total_registros: rango[0].n,
      turnos: uniq(dim.map((r) => r.turno)),
      lineas: uniq(dim.map((r) => r.linea)),
      formatos: uniq(dim.map((r) => r.formato)),
      pesometros: uniq(dim.map((r) => r.pesometro)),
      tipos: uniq(dim.map((r) => r.tipo)),
      controladores: uniq(dim.map((r) => r.controlador)),
      semanas,
    });
  }

  if (type === 'kpis') return NextResponse.json(computeKpis(await fetchRows(f)));

  if (type === 'scatter') {
    const maxPoints = parseInt(qsp.get('max_points')) || 3500;
    const rows = await fetchRows(f);
    const totalRaw = rows.reduce((a, r) => a + r.pesos.length, 0);
    const stride = Math.max(1, Math.ceil(totalRaw / maxPoints));
    const mins = rows.filter(r => r.peso_min > 0).map(r => r.peso_min);
    const maxs = rows.filter(r => r.peso_max > 0).map(r => r.peso_max);
    const objs = rows.filter(r => r.objetivo > 0).map(r => r.objetivo);
    const points = [];
    let raw = 0;
    for (const r of rows) {
      for (let i = 0; i < r.pesos.length; i++) {
        const w = r.pesos[i];
        raw++;
        if (stride > 1 && raw % stride !== 0) continue;
        const status = (r.peso_min > 0 && w < r.peso_min) ? 'underweight'
          : (r.peso_max > 0 && w > r.peso_max) ? 'overweight' : 'in_spec';
        points.push({
          x: points.length + 1, y: Math.round(w * 100) / 100, status,
          date: `${r.fecha} ${r.hora || ''}`.trim(), linea: r.linea, formato: r.formato,
          pesometro: r.pesometro, tipo: r.tipo,
          id: r.id, t: 'M' + (i + 1), min: r.peso_min, max: r.peso_max,
        });
      }
    }
    return NextResponse.json({
      points, total_points: totalRaw,
      lsl: mins.length ? r10(percentile(mins, 50)) : 0,
      usl: maxs.length ? r10(percentile(maxs, 50)) : 0,
      target: objs.length ? r10(percentile(objs, 50)) : 0,
    });
  }

  if (type === 'distribution') {
    const numBins = parseInt(qsp.get('bins')) || 35;
    const rows = await fetchRows(f, 4000);
    const weights = [];
    for (const r of rows) weights.push(...r.pesos);
    if (weights.length < 5)
      return NextResponse.json({ bins: [], counts: [], normal_curve: [], mu: 0, sigma: 0, lsl: 0, usl: 0, total: weights.length });
    const q1 = percentile(weights, 1), q99 = percentile(weights, 99);
    const plot = weights.filter(w => w >= q1 && w <= q99);
    const lo = Math.min(...plot), hi = Math.max(...plot);
    const width = (hi - lo) / numBins || 1;
    const counts = Array(numBins).fill(0);
    for (const w of plot) { counts[Math.min(numBins - 1, Math.floor((w - lo) / width))]++; }
    const bins = counts.map((_, i) => r10(lo + width * (i + 0.5)));
    const mu = mean(weights), sigma = std(weights);
    const normal_curve = counts.map((c, i) => {
      if (sigma <= 0) return 0;
      const pdf = Math.exp(-((bins[i] - mu) ** 2) / (2 * sigma * sigma)) / (sigma * Math.sqrt(2 * Math.PI));
      return Math.round(pdf * plot.length * width * 10) / 10;
    });
    const mins = rows.filter(r => r.peso_min > 0).map(r => r.peso_min);
    const maxs = rows.filter(r => r.peso_max > 0).map(r => r.peso_max);
    return NextResponse.json({
      bins, counts, normal_curve,
      mu: Math.round(mu * 100) / 100, sigma: Math.round(sigma * 100) / 100,
      lsl: mins.length ? r10(percentile(mins, 50)) : 0,
      usl: maxs.length ? r10(percentile(maxs, 50)) : 0,
      total: weights.length,
    });
  }

  if (type === 'control') {
    const maxSamples = parseInt(qsp.get('max_samples')) || 150;
    const rows = (await fetchRows(f)).filter(r => r.promedio != null);
    if (!rows.length) return NextResponse.json({ samples: [], grand_mean: 0, ucl: 0, lcl: 0 });
    let serie = rows;
    if (rows.length > maxSamples) {
      const step = Math.ceil(rows.length / maxSamples);
      serie = rows.filter((_, i) => i % step === 0);
    }
    const means = serie.map(r => r.promedio);
    const grand = mean(means), desv = std(means);
    const ucl = grand + 3 * desv, lcl = Math.max(0, grand - 3 * desv);
    return NextResponse.json({
      samples: serie.map(r => ({
        label: `${r.fecha} ${r.linea} · ${r.pesometro}`, mean: Math.round(r.promedio * 100) / 100,
        date: r.fecha, linea: r.linea, formato: r.formato, pesometro: r.pesometro,
        out_of_control: r.promedio > ucl || r.promedio < lcl,
      })),
      grand_mean: Math.round(grand * 100) / 100,
      ucl: Math.round(ucl * 100) / 100, lcl: Math.round(lcl * 100) / 100,
    });
  }

  if (type === 'lines') {
    const rows = await fetchRows(f);
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.linea)) map.set(r.linea, []);
      map.get(r.linea).push(r);
    }
    const lines = [], boxplot = [], compliance = [];
    for (const [linea, group] of map) {
      const weights = [];
      for (const r of group) weights.push(...r.pesos);
      if (weights.length < 10) continue;
      const q1 = percentile(weights, 25), med = percentile(weights, 50), q3 = percentile(weights, 75);
      const iqr = q3 - q1;
      lines.push(linea);
      boxplot.push([
        r10(Math.max(Math.min(...weights), q1 - 1.5 * iqr)), r10(q1), r10(med), r10(q3),
        r10(Math.min(Math.max(...weights), q3 + 1.5 * iqr)),
      ]);
      let under = 0, over = 0, inn = 0;
      for (const r of group) { under += r.count_under; over += r.count_over; inn += r.count_in; }
      const total = under + over + inn;
      compliance.push({
        linea,
        pct_in: total ? r10((inn / total) * 100) : 0,
        pct_under: total ? r10((under / total) * 100) : 0,
        pct_over: total ? r10((over / total) * 100) : 0,
      });
    }
    return NextResponse.json({ lines, boxplot_data: boxplot, compliance });
  }

  if (type === 'pesometro') {
    const accs = pesometroAcc(await fetchRows(f));
    const pesometros = [];
    for (const a of accs) {
      if (a.sObj <= 0 || !a.nProm) continue;
      const objProm = a.sObj / a.n;
      const pctMinRaw = (a.sMin / a.sObj) * 100;
      const pctMaxRaw = (a.sMax / a.sObj) * 100;
      const pctRealRaw = (a.sProm / a.nProm / objProm) * 100;
      const st = techStatus(pctMinRaw, pctMaxRaw, pctRealRaw);
      pesometros.push({
        pesometro: a.pesometro, n_muestreos: a.n,
        pct_minimo: r10(pctMinRaw), pct_maximo: r10(pctMaxRaw), pct_real: r10(pctRealRaw),
        status: st.status, diff_pct: st.diff_pct, signal: st.signal, badge: st.badge,
      });
    }
    pesometros.sort((a, b) => b.n_muestreos - a.n_muestreos);
    return NextResponse.json({
      pesometros, total_pesometros: pesometros.length,
      total_muestreos: pesometros.reduce((s, t) => s + t.n_muestreos, 0),
    });
  }

  if (type === 'evolution') {
    const rows = await fetchRows(f);
    const pesometro = qsp.get('evolution_pesometro') || '';
    let serie = pesometro ? rows.filter(r => r.pesometro === pesometro) : rows;
    if (!serie.length) {
      const top = pesometroAcc(rows).filter(a => a.nProm).sort((a, b) => b.n - a.n)[0];
      if (top) serie = rows.filter(r => r.pesometro === top.pesometro);
    }
    const unit = (qsp.get('time_unit') || 'day').toLowerCase();
    const key = (r) => unit === 'month' ? r.fecha.slice(0, 7) : unit === 'week' ? weekKey(r.fecha) : r.fecha;
    const map = new Map();
    for (const r of serie) {
      const k = key(r);
      if (!map.has(k)) map.set(k, { periodo: k, n: 0, sObj: 0, sMin: 0, sMax: 0, sProm: 0, nProm: 0 });
      const a = map.get(k);
      a.n++;
      if (r.objetivo > 0) a.sObj += r.objetivo;
      if (r.peso_min > 0) a.sMin += r.peso_min;
      if (r.peso_max > 0) a.sMax += r.peso_max;
      if (r.promedio != null) { a.sProm += r.promedio; a.nProm++; }
    }
    const series = [...map.values()].sort((a, b) => (a.periodo < b.periodo ? -1 : 1)).map((a) => {
      const objProm = a.n ? a.sObj / a.n : 0;
      const st = techStatus((a.sMin / a.sObj) * 100, (a.sMax / a.sObj) * 100, (a.nProm ? a.sProm / a.nProm : 0) / objProm * 100);
      return {
        periodo: a.periodo, n_muestreos: a.n,
        pct_minimo: r10((a.sMin / a.sObj) * 100), pct_maximo: r10((a.sMax / a.sObj) * 100),
        pct_real: r10((a.nProm ? a.sProm / a.nProm : 0) / objProm * 100),
        status: st.status, diff_pct: st.diff_pct, signal: st.signal, badge: st.badge,
      };
    });
    return NextResponse.json({
      pesometro: serie[0]?.pesometro || pesometro || '',
      time_unit: unit,
      global_pct_minimo: r10(mean(series.map(s => s.pct_minimo))),
      global_pct_maximo: r10(mean(series.map(s => s.pct_maximo))),
      global_pct_real: r10(mean(series.map(s => s.pct_real))),
      series, total_muestreos: series.reduce((s, x) => s + x.n_muestreos, 0),
    });
  }

  if (type === 'samples') {
    const page = Math.max(1, parseInt(qsp.get('page')) || 1);
    const size = Math.min(100, Math.max(5, parseInt(qsp.get('page_size')) || 20));
    const sortKeys = { fecha: 'pr.fecha', hora: 'mc.created_at', turno: 'pr.turno', linea: 'l.codigo', formato: 'f.nombre', pesometro: 'pm.codigo', tipo: 'c.tipo' };
    const sortBy = sortKeys[qsp.get('sort_by')] || 'pr.fecha';
    const dir = (qsp.get('sort_order') || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const { sql: whereSql, params: p } = buildWhere(f);
    const joins = `mc JOIN config_pesometro c ON c.id=mc.config_pesometro_id JOIN calibraciones cal ON cal.id=c.calibracion_id JOIN programas pr ON pr.id=cal.programa_id JOIN lineas l ON l.id=pr.linea_id JOIN formatos f ON f.id=pr.formato_id JOIN pesometros pm ON pm.id=c.pesometro_id LEFT JOIN controladores ctl ON ctl.id=cal.controlador_id`;
    const { rows: cnt } = await q(`SELECT COUNT(*)::int AS total FROM muestreos_calibracion ${joins} WHERE ${whereSql}`, p);
    const total = cnt[0].total;
    const sql = BASE_SQL + ' WHERE ' + whereSql
      + ` ORDER BY ${sortBy} ${dir}, mc.created_at DESC, mc.id DESC LIMIT $${p.length + 1} OFFSET $${p.length + 2}`;
    const { rows } = await q(sql, [...p, size, (page - 1) * size]);
    const items = hydrate(rows).map(r => ({
      id: r.id, fecha: r.fecha, hora: r.hora, turno: r.turno, linea: r.linea, formato: r.formato,
      pesometro: r.pesometro, tipo: r.tipo, controlador: r.controlador,
      objetivo: r.objetivo, peso_min: r.peso_min, peso_max: r.peso_max,
      created_by: r.created_by,
      valores_raw: Array.isArray(r.valores) ? r.valores : JSON.parse(r.valores || '[]'),
      weights: r.pesos, total_tested: r.pesos.length,
      count_in: r.count_in, count_under: r.count_under, count_over: r.count_over,
      promedio: r.promedio != null ? Math.round(r.promedio * 100) / 100 : null,
      pct_compliance: r.pesos.length ? r10((r.count_in / r.pesos.length) * 100) : 0,
      std_dev: Math.round(std(r.pesos) * 100) / 100,
    }));
    return NextResponse.json({ page, page_size: size, total_records: total, total_pages: Math.max(1, Math.ceil(total / size)), items });
  }

  if (type === 'export') {
    const rows = await fetchRows(f, 10000);
    const head = 'id;fecha;hora;turno;linea;formato;pesometro;tipo;controlador;objetivo;peso_min;peso_max;promedio;desviacion;en_rango;bajo_peso;sobrepeso;m1..m10';
    const lines = [head];
    for (const r of rows) {
      const t = (Array.isArray(r.valores) ? r.valores : []).map(v => (v == null ? '' : v)).join(',');
      lines.push([
        r.id, r.fecha, r.hora || '', r.turno, r.linea, r.formato,
        r.pesometro || '', r.tipo || '', r.controlador || '', r.objetivo ?? '',
        r.peso_min ?? '', r.peso_max ?? '', r.promedio ?? '',
        r.sobrepeso_pct != null ? Math.round(r.sobrepeso_pct * 100) / 100 : '',
        r.count_in, r.count_under, r.count_over, t,
      ].join(';'));
    }
    return new NextResponse('\uFEFF' + lines.join('\n'), {
      headers: { 'Content-Disposition': 'attachment; filename="calibrados_filtrados.csv"', 'Content-Type': 'text/csv; charset=utf-8' },
    });
  }

  throw { status: 400, message: 'tipo no soportado' };
});

function weekKey(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return isoWeek(new Date(Date.UTC(y, m - 1, d)));
}
function isoWeek(d) {
  const date = new Date(d);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}W${String(week).padStart(2, '0')}`;
}
