export const dynamic = 'force-dynamic';
import { q } from '../../../lib/db';
import bcrypt from 'bcryptjs';
import { withApi } from '../../../lib/api';
import { getSessionUser, requireRole } from '../../../lib/session';
import { NextResponse } from 'next/server';

export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const { rows } = await q('SELECT id, username, full_name, role, active, must_change_password, puesto, firma IS NOT NULL AS tiene_firma, created_at FROM users ORDER BY id');
  return NextResponse.json(rows);
});

export const POST = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['admin']);
  const body = await req.json();
  const { username, password, full_name, puesto } = body;
  let { role } = body;
  if (!username || !password || !full_name)
    throw { status: 400, message: 'Usuario, clave y nombre completo son obligatorios' };
  role = ['operador', 'admin'].includes(role) ? role : 'operador';
  if (password.length < 6) throw { status: 400, message: 'La clave debe tener al menos 6 caracteres' };
  try {
    const { rows } = await q(
      `INSERT INTO users (username, password_hash, full_name, role, must_change_password, puesto, created_by)
       VALUES ($1,$2,$3,$4,TRUE,$5,$6) RETURNING id, username, full_name, role`,
      [username.toLowerCase().trim(), bcrypt.hashSync(password, 10), full_name, role, puesto || null, user.username]
    );
    return NextResponse.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw { status: 400, message: 'Ese usuario ya existe' };
    throw e;
  }
});

export const PUT = withApi(async (req) => {
  const me = await getSessionUser(req);
  requireRole(me, ['admin']);
  const { id, full_name, role, active, password, puesto, firma } = await req.json();
  if (role !== undefined && !['operador', 'admin'].includes(role))
    throw { status: 400, message: 'Rol inválido' };
  if (password) {
    await q('UPDATE users SET password_hash=$1 WHERE id=$2', [bcrypt.hashSync(password, 10), id]);
  }
  const { rows } = await q(
    `UPDATE users SET
       full_name = COALESCE($1, full_name), role = COALESCE($2, role), active = COALESCE($3, active),
       puesto = COALESCE($4, puesto), firma = COALESCE($5, firma)
     WHERE id=$6 RETURNING id, username, full_name, role, active, puesto`,
    [full_name, role, active, puesto !== undefined ? puesto : null, firma !== undefined ? firma : null, id]
  );
  if (!rows[0]) throw { status: 404, message: 'No existe' };
  return NextResponse.json(rows[0]);
});
