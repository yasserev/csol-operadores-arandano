export const dynamic = 'force-dynamic';
import { q } from '../../../../lib/db';
import bcrypt from 'bcryptjs';
import { withApi } from '../../../../lib/api';
import { makeToken, getCookieName } from '../../../../lib/session';
import { NextResponse } from 'next/server';

export const POST = withApi(async (req) => {
  const { username, password } = await req.json();
  const { rows } = await q('SELECT * FROM users WHERE username=$1 AND active=TRUE', [username]);
  const user = rows[0];
  if (!user || !bcrypt.compareSync(password || '', user.password_hash))
    throw { status: 401, message: 'Usuario o contraseña incorrectos' };
  if (!['operador', 'admin'].includes(user.role))
    throw { status: 403, message: 'Tu rol ya no está habilitado en esta versión. Contacta al administrador.' };
  const res = NextResponse.json({ user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role, must_change_password: user.must_change_password } });
  res.cookies.set(getCookieName(), makeToken({ id: user.id, role: user.role, must_change_password: user.must_change_password }), {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 43200,
  });
  return res;
});
