export const dynamic = 'force-dynamic';
import { q } from '../../../../lib/db';
import bcrypt from 'bcryptjs';
import { withApi } from '../../../../lib/api';
import { getSessionUser, getCookieName, makeToken } from '../../../../lib/session';
import { NextResponse } from 'next/server';

// Cualquier usuario autenticado cambia su propia clave
export const POST = withApi(async (req) => {
  const user = await getSessionUser(req);
  if (!user) throw { status: 401, message: 'No autenticado' };
  const { password } = await req.json();
  if (!password || password.length < 6)
    throw { status: 400, message: 'La nueva clave debe tener al menos 6 caracteres' };
  await q('UPDATE users SET password_hash=$1, must_change_password=FALSE WHERE id=$2', [
    bcrypt.hashSync(password, 10), user.id,
  ]);
  // Renueva la sesión sin la marca de "clave temporal" para no volver a redirigir al cambio.
  const res = NextResponse.json({ ok: true });
  res.cookies.set(getCookieName(), makeToken({ id: user.id, role: user.role, must_change_password: false }), {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 43200,
  });
  return res;
});
