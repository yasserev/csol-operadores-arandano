import crypto from 'crypto';
import { q } from './db';

const SECRET = Buffer.from(process.env.SESSION_SECRET || 'dev-secret-cambiar');
const COOKIE = 'pa_session';

const sign = (payload) =>
  crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

export function makeToken(u) {
  const payload = Buffer.from(
    JSON.stringify({
      id: u.id,
      role: u.role,
      mcp: !!u.must_change_password, // clave temporal: debe cambiarla antes de usar el sistema
      exp: Date.now() + 12 * 3600 * 1000,
    })
  ).toString('base64url');
  return payload + '.' + sign(payload);
}

export function parseToken(token) {
  try {
    const [payload, sig] = token.split('.');
    if (sign(payload) !== sig) return null;
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (d.exp < Date.now()) return null;
    return d;
  } catch {
    return null;
  }
}

export function getCookieName() {
  return COOKIE;
}

export async function getSessionUser(req) {
  const cookie = req.headers.get?.('cookie') || '';
  const m = cookie.match(new RegExp(`${COOKIE}=([^;]+)`));
  if (!m) return null;
  const d = parseToken(decodeURIComponent(m[1]));
  if (!d) return null;
  const { rows } = await q(
    'SELECT id, username, full_name, role FROM users WHERE id=$1 AND active=TRUE',
    [d.id]
  );
  return rows[0] || null;
}

export function requireRole(user, roles) {
  if (!user) throw { status: 401, message: 'No autenticado' };
  if (roles && !roles.includes(user.role))
    throw { status: 403, message: 'Sin permisos para esta acción' };
  return user;
}

export const ROLES = {
  admin: 'Administrador',
  operador: 'Operador',
};
