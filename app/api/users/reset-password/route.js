export const dynamic = 'force-dynamic';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { q } from '../../../../lib/db';
import { withApi } from '../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../lib/session';

// Alfabeto sin caracteres ambiguos (sin 0/O, 1/l/I) para poder dictarla o copiarla.
const ALFABETO = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO = 12;

function generarClave() {
  let clave = '';
  while (clave.length < LARGO) {
    for (const byte of crypto.randomBytes(LARGO * 2)) {
      if (byte >= 256 - (256 % ALFABETO.length)) continue; // descarta el resto: evita sesgo
      clave += ALFABETO[byte % ALFABETO.length];
      if (clave.length === LARGO) break;
    }
  }
  return clave;
}

// Un administrador genera una clave temporal; el usuario deberá cambiarla al ingresar.
export const POST = withApi(async (req) => {
  const me = await getSessionUser(req);
  requireRole(me, ['admin']);
  const { id } = await req.json();
  if (!id) throw { status: 400, message: 'Falta el usuario' };

  const { rows } = await q('SELECT id, username, active FROM users WHERE id=$1', [id]);
  const target = rows[0];
  if (!target) throw { status: 404, message: 'El usuario no existe' };
  if (!target.active)
    throw { status: 400, message: 'El usuario está inactivo: actívelo antes de resetear su clave' };

  const password = generarClave();
  await q('UPDATE users SET password_hash=$1, must_change_password=TRUE WHERE id=$2', [
    bcrypt.hashSync(password, 10),
    target.id,
  ]);

  return NextResponse.json({ ok: true, id: target.id, username: target.username, password });
});
