export const dynamic = 'force-dynamic';
import { q } from '../../../../lib/db';
import { withApi, params } from '../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../lib/session';
import { NextResponse } from 'next/server';

// Maestros genéricos: GET lista, POST crea, PUT actualiza, DELETE desactiva
const TABLES = {
  lineas: { t: 'lineas', cols: ['codigo', 'nombre'] },
  formatos: { t: 'formatos', cols: ['nombre'] },
  controladores: { t: 'controladores', cols: ['nombre'] },
  pesometros: { t: 'pesometros', cols: ['linea_id', 'codigo'], filter: 'linea_id' },
};

function defFor(ctx) {
  const def = TABLES[ctx.params.table];
  if (!def) throw { status: 404, message: 'Maestro no encontrado' };
  return def;
}

export const GET = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user);
  const def = defFor(ctx);
  const qsp = params(req);
  const all = qsp.get('all') === '1';
  let sql = `SELECT * FROM ${def.t}` + (all ? '' : ' WHERE active=TRUE');
  const qp = [];
  if (def.filter && qsp.get(def.filter)) {
    qp.push(qsp.get(def.filter));
    sql += `${all ? ' WHERE' : ' AND'} ${def.filter}=$1`;
  }
  sql += ' ORDER BY id';
  const { rows } = await q(sql, qp);
  return NextResponse.json(rows);
});

export const POST = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const body = await req.json();
  if (!def.cols.every((c) => body[c] !== undefined && body[c] !== '' && body[c] !== null))
    throw { status: 400, message: 'Datos incompletos' };
  const cols = [...def.cols, 'created_by'];
  const vals = [...def.cols.map((c) => body[c]), user.username];
  try {
    const { rows } = await q(
      `INSERT INTO ${def.t} (${cols.join(',')}) VALUES (${vals.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
      vals
    );
    return NextResponse.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw { status: 400, message: 'Ya existe un registro con ese valor' };
    throw e;
  }
});

export const PUT = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const body = await req.json();
  const qsp = params(req);
  const id = qsp.get('id');
  if (body.active !== undefined && typeof body.active !== 'boolean')
    throw { status: 400, message: 'Estado inválido' };
  const setCols = [...def.cols, 'active'].filter((c) => body[c] !== undefined);
  if (!setCols.length) throw { status: 400, message: 'Nada que actualizar' };
  try {
    const { rows } = await q(
      `UPDATE ${def.t} SET ${setCols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${setCols.length + 1} RETURNING *`,
      [...setCols.map((c) => body[c]), id]
    );
    if (!rows[0]) throw { status: 404, message: 'No existe' };
    return NextResponse.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw { status: 400, message: 'Ya existe un registro con ese valor' };
    throw e;
  }
});

export const DELETE = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const def = defFor(ctx);
  const { rows } = await q(`UPDATE ${def.t} SET active=FALSE WHERE id=$1 RETURNING id`, [params(req).get('id')]);
  if (!rows[0]) throw { status: 404, message: 'No existe' };
  return NextResponse.json({ ok: true });
});
