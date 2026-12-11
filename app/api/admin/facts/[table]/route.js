export const dynamic = 'force-dynamic';
import pool, { q } from '../../../../../lib/db';
import { withApi, params } from '../../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../../lib/session';
import { NextResponse } from 'next/server';

// Administración de las tablas de hecho (datos que registra el operador).
// GET    /api/admin/facts/[table]        -> { rows, options }
// POST   /api/admin/facts/[table]        -> crea
// PUT    /api/admin/facts/[table]?id=    -> actualiza
// DELETE /api/admin/facts/[table]?id=    -> elimina (con cascada)
// tablas: programas | calibraciones | configs | muestreos

const PROG_LABEL = `to_char(p.fecha,'DD/MM/YYYY') || ' · ' || p.turno || ' · ' || l.codigo || ' · ' || f.nombre`;

const DEFS = {
  programas: {
    table: 'programas',
    fields: ['fecha', 'turno', 'linea_id', 'formato_id'],
    list: `SELECT p.id, to_char(p.fecha,'YYYY-MM-DD') AS fecha, p.turno, p.linea_id, p.formato_id,
                  l.codigo AS linea, f.nombre AS formato, p.created_by, p.created_at
           FROM programas p
           JOIN lineas l ON l.id=p.linea_id
           JOIN formatos f ON f.id=p.formato_id
           WHERE 1=1 {WHERE}
           ORDER BY p.fecha DESC, p.turno, l.codigo`,
    options: async () => ({
      lineas: (await q('SELECT id, codigo, nombre FROM lineas ORDER BY codigo')).rows,
      formatos: (await q('SELECT id, nombre FROM formatos ORDER BY nombre')).rows,
    }),
  },

  calibraciones: {
    table: 'calibraciones',
    fields: ['programa_id', 'controlador_id', 'peso_objetivo', 'peso_min', 'peso_max'],
    list: `SELECT c.id, c.programa_id, c.controlador_id,
                  c.peso_objetivo::float8 AS peso_objetivo, c.peso_min::float8 AS peso_min, c.peso_max::float8 AS peso_max,
                  to_char(p.fecha,'YYYY-MM-DD') AS fecha, p.turno, l.codigo AS linea, f.nombre AS formato,
                  ctl.nombre AS controlador, c.created_by
           FROM calibraciones c
           JOIN programas p ON p.id=c.programa_id
           JOIN lineas l ON l.id=p.linea_id
           JOIN formatos f ON f.id=p.formato_id
           LEFT JOIN controladores ctl ON ctl.id=c.controlador_id
           WHERE 1=1 {WHERE}
           ORDER BY p.fecha DESC, p.turno, l.codigo`,
    options: async () => ({
      programas: (await q(`SELECT p.id, p.linea_id, ${PROG_LABEL} AS label
                           FROM programas p JOIN lineas l ON l.id=p.linea_id JOIN formatos f ON f.id=p.formato_id
                           ORDER BY p.fecha DESC, p.turno, l.codigo`)).rows,
      controladores: (await q('SELECT id, nombre FROM controladores ORDER BY nombre')).rows,
    }),
  },

  configs: {
    table: 'config_pesometro',
    fields: ['calibracion_id', 'pesometro_id', 'tipo', 'vibrado_fino', 'vibrado_rapido', 'fusion_auto', 'confirmado'],
    list: `SELECT c.id, c.calibracion_id, c.pesometro_id, c.tipo,
                  c.vibrado_fino::float8 AS vibrado_fino, c.vibrado_rapido::float8 AS vibrado_rapido, c.fusion_auto::float8 AS fusion_auto,
                  c.confirmado, c.created_by,
                  cal.programa_id, to_char(p.fecha,'YYYY-MM-DD') AS fecha, p.turno, p.linea_id,
                  l.codigo AS linea, f.nombre AS formato, pm.codigo AS pesometro
           FROM config_pesometro c
           JOIN calibraciones cal ON cal.id=c.calibracion_id
           JOIN programas p ON p.id=cal.programa_id
           JOIN lineas l ON l.id=p.linea_id
           JOIN formatos f ON f.id=p.formato_id
           JOIN pesometros pm ON pm.id=c.pesometro_id
           WHERE 1=1 {WHERE}
           ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo, c.id`,
    options: async () => ({
      calibraciones: (await q(`SELECT cal.id, cal.programa_id, p.linea_id, ${PROG_LABEL} AS label
                               FROM calibraciones cal
                               JOIN programas p ON p.id=cal.programa_id
                               JOIN lineas l ON l.id=p.linea_id
                               JOIN formatos f ON f.id=p.formato_id
                               ORDER BY p.fecha DESC, p.turno, l.codigo`)).rows,
      pesometros: (await q('SELECT id, codigo, linea_id FROM pesometros ORDER BY codigo')).rows,
    }),
  },

  muestreos: {
    table: 'muestreos_calibracion',
    fields: ['config_pesometro_id', 'valores'],
    list: `SELECT m.id, m.config_pesometro_id, m.valores, m.created_by, m.created_at,
                  c.tipo, pm.codigo AS pesometro,
                  to_char(p.fecha,'YYYY-MM-DD') AS fecha, p.turno, l.codigo AS linea, f.nombre AS formato
           FROM muestreos_calibracion m
           JOIN config_pesometro c ON c.id=m.config_pesometro_id
           JOIN calibraciones cal ON cal.id=c.calibracion_id
           JOIN programas p ON p.id=cal.programa_id
           JOIN lineas l ON l.id=p.linea_id
           JOIN formatos f ON f.id=p.formato_id
           JOIN pesometros pm ON pm.id=c.pesometro_id
           WHERE 1=1 {WHERE}
           ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo`,
    options: async () => ({
      configs: (await q(`SELECT c.id, c.calibracion_id, c.tipo, pm.codigo AS pesometro, ${PROG_LABEL} AS programa
                         FROM config_pesometro c
                         JOIN calibraciones cal ON cal.id=c.calibracion_id
                         JOIN programas p ON p.id=cal.programa_id
                         JOIN lineas l ON l.id=p.linea_id
                         JOIN formatos f ON f.id=p.formato_id
                         JOIN pesometros pm ON pm.id=c.pesometro_id
                         ORDER BY p.fecha DESC, p.turno, l.codigo, pm.codigo`)).rows,
    }),
  },
};

function defFor(ctx) {
  const def = DEFS[ctx.params.table];
  if (!def) throw { status: 404, message: 'Tabla no encontrada' };
  return def;
}

const norm = (table, b) => {
  if (table === 'programas') {
    const linea = Number(b.linea_id), formato = Number(b.formato_id);
    if (!b.fecha || !['Turno 1', 'Turno 2'].includes(b.turno) || !linea || !formato)
      throw { status: 400, message: 'Complete fecha, turno, línea y formato' };
    return { fecha: String(b.fecha).slice(0, 10), turno: b.turno, linea_id: linea, formato_id: formato };
  }
  if (table === 'calibraciones') {
    const pid = Number(b.programa_id);
    const nums = ['peso_objetivo', 'peso_min', 'peso_max'].map((k) => parseFloat(b[k]));
    if (!pid) throw { status: 400, message: 'Seleccione el programa' };
    if (nums.some((n) => !Number.isFinite(n) || n <= 0)) throw { status: 400, message: 'Los pesos deben ser números positivos' };
    if (nums[1] >= nums[2]) throw { status: 400, message: 'El peso mínimo debe ser menor al máximo' };
    const ctrl = b.controlador_id === '' || b.controlador_id == null ? null : Number(b.controlador_id);
    return { programa_id: pid, controlador_id: ctrl, peso_objetivo: nums[0], peso_min: nums[1], peso_max: nums[2] };
  }
  if (table === 'configs') {
    const calId = Number(b.calibracion_id), pesId = Number(b.pesometro_id);
    if (!calId || !pesId) throw { status: 400, message: 'Seleccione programa y pesómetro' };
    if (!['inicial', 'correccion'].includes(b.tipo)) throw { status: 400, message: 'Tipo inválido' };
    const nums = ['vibrado_fino', 'vibrado_rapido', 'fusion_auto'].map((k) => parseFloat(b[k]));
    if (nums.some((n) => !Number.isFinite(n) || n < 0))
      throw { status: 400, message: 'Vibrado y fusión deben ser números ≥ 0' };
    return {
      calibracion_id: calId, pesometro_id: pesId, tipo: b.tipo,
      vibrado_fino: nums[0], vibrado_rapido: nums[1], fusion_auto: nums[2],
      confirmado: b.confirmado === true || b.confirmado === 'true',
    };
  }
  if (table === 'muestreos') {
    const cid = Number(b.config_pesometro_id);
    if (!cid) throw { status: 400, message: 'Seleccione la configuración' };
    const vals = Array.isArray(b.valores) ? b.valores : [];
    if (vals.length !== 10) throw { status: 400, message: 'Se requieren 10 valores de muestreo' };
    const nums = vals.map((v) => (v === '' || v == null ? null : parseFloat(v)));
    if (nums.some((n) => n !== null && (!Number.isFinite(n) || n < 0)))
      throw { status: 400, message: 'Valores de peso inválidos' };
    if (nums.every((n) => n === null)) throw { status: 400, message: 'Registre al menos un peso (o elimine la fila)' };
    return { config_pesometro_id: cid, valores: JSON.stringify(nums) };
  }
  throw { status: 400, message: 'Tabla no soportada' };
};

function placeholders(def, i) {
  return (def.table === 'muestreos_calibracion' && def.fields[i] === 'valores') ? `$${i + 1}::jsonb` : `$${i + 1}`;
}
function setExpr(def, i) {
  return (def.table === 'muestreos_calibracion' && def.fields[i] === 'valores')
    ? `${def.fields[i]}=$${i + 1}::jsonb`
    : `${def.fields[i]}=$${i + 1}`;
}

async function assertConfigLine(calId, pesId) {
  const { rows } = await q(
    `SELECT p.linea_id AS prog_linea, pm.linea_id AS pes_linea
       FROM calibraciones cal
       JOIN programas p ON p.id=cal.programa_id
       JOIN pesometros pm ON pm.id=$2
      WHERE cal.id=$1`,
    [calId, pesId]
  );
  if (!rows[0]) throw { status: 400, message: 'Calibración o pesómetro no encontrado' };
  if (Number(rows[0].prog_linea) !== Number(rows[0].pes_linea))
    throw { status: 400, message: 'El pesómetro no pertenece a la línea del programa' };
}

export const GET = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const qsp = params(req);
  const desde = (qsp.get('desde') || '').slice(0, 10);
  const hasta = (qsp.get('hasta') || '').slice(0, 10);
  if (desde && hasta && desde > hasta)
    throw { status: 400, message: 'La fecha "desde" no puede ser mayor que la "hasta"' };
  const vals = [];
  const cond = [];
  if (desde) { vals.push(desde); cond.push(`p.fecha >= $${vals.length}`); }
  if (hasta) { vals.push(hasta); cond.push(`p.fecha <= $${vals.length}`); }
  const hasRange = !!(desde || hasta);
  let sql = def.list.replace('{WHERE}', cond.length ? ' AND ' + cond.join(' AND ') : '');
  sql += ` LIMIT ${hasRange ? 10000 : 500}`;
  const { rows } = await q(sql, vals);
  const options = def.options ? await def.options() : {};
  return NextResponse.json({ rows, options, desde, hasta, limited: !hasRange, capped: rows.length >= (hasRange ? 10000 : 500) });
});

export const POST = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const data = norm(ctx.params.table, await req.json());
  if (ctx.params.table === 'configs') await assertConfigLine(data.calibracion_id, data.pesometro_id);
  const cols = [...def.fields, 'created_by'];
  const ph = [...def.fields.map((f, i) => placeholders(def, i)), `$${def.fields.length + 1}`];
  try {
    const { rows } = await q(
      `INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${ph.join(',')}) RETURNING id`,
      [...def.fields.map((f) => data[f]), user.username]
    );
    return NextResponse.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw { status: 400, message: 'Ya existe un registro con esos datos' };
    throw e;
  }
});

export const PUT = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const id = Number(params(req).get('id'));
  if (!id) throw { status: 400, message: 'Falta id' };
  const data = norm(ctx.params.table, await req.json());
  if (ctx.params.table === 'configs') await assertConfigLine(data.calibracion_id, data.pesometro_id);
  if (ctx.params.table === 'programas') {
    const { rows: bad } = await q(
      `SELECT COUNT(*)::int AS n FROM config_pesometro c
         JOIN calibraciones cal ON cal.id=c.calibracion_id
         JOIN pesometros pm ON pm.id=c.pesometro_id
        WHERE cal.programa_id=$1 AND pm.linea_id<>$2`,
      [id, data.linea_id]
    );
    if (bad[0].n > 0) throw { status: 400, message: 'El programa tiene configuraciones con pesómetros de otra línea' };
  }
  if (def.table === 'calibraciones') {
    const { rows: bad } = await q(
      `SELECT COUNT(*)::int AS n FROM config_pesometro c
         JOIN pesometros pm ON pm.id=c.pesometro_id
         JOIN programas p ON p.id=$2
        WHERE c.calibracion_id=$1 AND pm.linea_id<>p.linea_id`,
      [id, data.programa_id]
    );
    if (bad[0].n > 0) throw { status: 400, message: 'La calibración tiene configuraciones de otra línea' };
  }
  try {
    const { rows } = await q(
      `UPDATE ${def.table} SET ${def.fields.map((f, i) => setExpr(def, i)).join(',')} WHERE id=$${def.fields.length + 1} RETURNING id`,
      [...def.fields.map((f) => data[f]), id]
    );
    if (!rows[0]) throw { status: 404, message: 'No existe' };
    return NextResponse.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw { status: 400, message: 'Ya existe un registro con esos datos' };
    throw e;
  }
});

export const DELETE = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const table = defFor(ctx).table;
  const id = Number(params(req).get('id'));
  if (!id) throw { status: 400, message: 'Falta id' };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (table === 'programas') {
      await client.query(
        `DELETE FROM muestreos_calibracion WHERE config_pesometro_id IN (
           SELECT c.id FROM config_pesometro c JOIN calibraciones cal ON cal.id=c.calibracion_id WHERE cal.programa_id=$1)`,
        [id]
      );
      await client.query(
        `DELETE FROM config_pesometro WHERE calibracion_id IN (SELECT id FROM calibraciones WHERE programa_id=$1)`,
        [id]
      );
      await client.query('DELETE FROM calibraciones WHERE programa_id=$1', [id]);
      const r = await client.query('DELETE FROM programas WHERE id=$1', [id]);
      if (!r.rowCount) throw { status: 404, message: 'No existe' };
    } else if (table === 'calibraciones') {
      await client.query(
        `DELETE FROM muestreos_calibracion WHERE config_pesometro_id IN (SELECT id FROM config_pesometro WHERE calibracion_id=$1)`,
        [id]
      );
      await client.query('DELETE FROM config_pesometro WHERE calibracion_id=$1', [id]);
      const r = await client.query('DELETE FROM calibraciones WHERE id=$1', [id]);
      if (!r.rowCount) throw { status: 404, message: 'No existe' };
    } else if (table === 'config_pesometro') {
      const r = await client.query('DELETE FROM config_pesometro WHERE id=$1', [id]);
      if (!r.rowCount) throw { status: 404, message: 'No existe' };
    } else {
      const r = await client.query('DELETE FROM muestreos_calibracion WHERE id=$1', [id]);
      if (!r.rowCount) throw { status: 404, message: 'No existe' };
    }
    await client.query('COMMIT');
    return NextResponse.json({ ok: true });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    client.release();
  }
});
