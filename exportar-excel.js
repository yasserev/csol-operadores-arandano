require('dotenv').config({ path: '.env.local', quiet: true });
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { Pool } = require('pg');

const [desde = '', hasta = ''] = process.argv.slice(2);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } });

function filtroFecha(alias = 'p') {
  const cond = [], vals = [];
  if (desde) { vals.push(desde); cond.push(`${alias}.fecha >= $${vals.length}`); }
  if (hasta) { vals.push(hasta); cond.push(`${alias}.fecha <= $${vals.length}`); }
  return { sql: cond.length ? ' AND ' + cond.join(' AND ') : '', vals };
}

const M = (i) => `(m.valores->>${i})::float8 AS m${i + 1}`;

const SQL = {
  Registros: `
    SELECT p.id AS programa_id,
           to_char(p.fecha, 'YYYY-MM-DD') AS fecha,
           p.turno,
           l.codigo AS linea,
           f.nombre AS formato,
           ctl.nombre AS controlador,
           cal.peso_objetivo::float8, cal.peso_min::float8, cal.peso_max::float8,
           c.id AS configuracion_id,
           pm.codigo AS pesometro,
           c.tipo, c.vibrado_fino::float8, c.vibrado_rapido::float8, c.fusion_auto::float8, c.confirmado,
           ${Array.from({ length: 10 }, (_, i) => M(i)).join(',\n           ')},
           p.created_by AS programa_registrado_por,
           c.created_by AS configuracion_registrada_por,
           m.created_by AS muestreo_registrado_por,
           to_char(c.created_at, 'YYYY-MM-DD HH24:MI') AS configuracion_fecha_hora,
           to_char(m.created_at, 'YYYY-MM-DD HH24:MI') AS muestreo_fecha_hora
      FROM programas p
      JOIN lineas l ON l.id = p.linea_id
      JOIN formatos f ON f.id = p.formato_id
      LEFT JOIN calibraciones cal ON cal.programa_id = p.id
      LEFT JOIN controladores ctl ON ctl.id = cal.controlador_id
      LEFT JOIN config_pesometro c ON c.calibracion_id = cal.id
      LEFT JOIN pesometros pm ON pm.id = c.pesometro_id
      LEFT JOIN muestreos_calibracion m ON m.config_pesometro_id = c.id
     WHERE 1=1 {FECHA}
     ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo, c.id`,

  Programas: `
    SELECT p.id,
           to_char(p.fecha, 'YYYY-MM-DD') AS fecha,
           p.turno,
           l.codigo AS linea,
           f.nombre AS formato,
           p.created_by, to_char(p.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
      FROM programas p
      JOIN lineas l ON l.id = p.linea_id
      JOIN formatos f ON f.id = p.formato_id
     WHERE 1=1 {FECHA}
     ORDER BY p.fecha DESC, p.turno, l.codigo`,

  Calibraciones: `
    SELECT cal.id,
           to_char(p.fecha, 'YYYY-MM-DD') AS fecha,
           p.turno,
           l.codigo AS linea,
           f.nombre AS formato,
           ctl.nombre AS controlador,
           cal.peso_objetivo::float8, cal.peso_min::float8, cal.peso_max::float8,
           cal.created_by, to_char(cal.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
      FROM calibraciones cal
      JOIN programas p ON p.id = cal.programa_id
      JOIN lineas l ON l.id = p.linea_id
      JOIN formatos f ON f.id = p.formato_id
      LEFT JOIN controladores ctl ON ctl.id = cal.controlador_id
     WHERE 1=1 {FECHA}
     ORDER BY p.fecha DESC, p.turno, l.codigo`,

  Configuraciones: `
    SELECT c.id,
           to_char(p.fecha, 'YYYY-MM-DD') AS fecha,
           p.turno,
           l.codigo AS linea,
           f.nombre AS formato,
           pm.codigo AS pesometro,
           c.tipo, c.vibrado_fino::float8, c.vibrado_rapido::float8, c.fusion_auto::float8, c.confirmado,
           c.created_by, to_char(c.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
      FROM config_pesometro c
      JOIN calibraciones cal ON cal.id = c.calibracion_id
      JOIN programas p ON p.id = cal.programa_id
      JOIN lineas l ON l.id = p.linea_id
      JOIN formatos f ON f.id = p.formato_id
      JOIN pesometros pm ON pm.id = c.pesometro_id
     WHERE 1=1 {FECHA}
     ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo`,

  Muestreos: `
    SELECT m.id,
           to_char(p.fecha, 'YYYY-MM-DD') AS fecha,
           p.turno,
           l.codigo AS linea,
           f.nombre AS formato,
           pm.codigo AS pesometro,
           c.tipo,
           ${Array.from({ length: 10 }, (_, i) => M(i)).join(',\n           ')},
           m.created_by, to_char(m.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
      FROM muestreos_calibracion m
      JOIN config_pesometro c ON c.id = m.config_pesometro_id
      JOIN calibraciones cal ON cal.id = c.calibracion_id
      JOIN programas p ON p.id = cal.programa_id
      JOIN lineas l ON l.id = p.linea_id
      JOIN formatos f ON f.id = p.formato_id
      JOIN pesometros pm ON pm.id = c.pesometro_id
     WHERE 1=1 {FECHA}
     ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo`,

  Lineas: `SELECT id, codigo, nombre, active FROM lineas ORDER BY codigo`,
  Formatos: `SELECT id, nombre, active FROM formatos ORDER BY nombre`,
  Controladores: `SELECT id, nombre, active FROM controladores ORDER BY nombre`,
  Pesometros: `SELECT pm.id, l.codigo AS linea, pm.codigo AS pesometro, pm.active
                 FROM pesometros pm JOIN lineas l ON l.id = pm.linea_id ORDER BY l.codigo, pm.codigo`,
};

(async () => {
  const f = filtroFecha('p');
  const wb = XLSX.utils.book_new();
  const resumen = [];

  for (const [nombre, sql] of Object.entries(SQL)) {
    const usaFecha = sql.includes('{FECHA}');
    const { rows } = await pool.query(sql.replace('{FECHA}', f.sql), usaFecha ? f.vals : []);
    const ws = XLSX.utils.json_to_sheet(rows);
    const headers = rows[0] ? Object.keys(rows[0]) : [];
    ws['!cols'] = headers.map((h) => ({ wch: Math.min(34, Math.max(10, h.length + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, nombre.slice(0, 31));
    resumen.push(`${nombre}: ${rows.length}`);
  }

  const dir = path.join(__dirname, 'exports');
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, `Calibrados_${desde || 'todos'}_${hasta || 'todos'}.xlsx`);
  XLSX.writeFile(wb, archivo);

  console.log(resumen.join(' | '));
  console.log('Archivo generado:', archivo);
  await pool.end();
})().catch(async (e) => {
  console.error('ERROR:', e.message);
  try { await pool.end(); } catch {}
  process.exit(1);
});
