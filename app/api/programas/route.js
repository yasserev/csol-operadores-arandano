export const dynamic = 'force-dynamic';
import { q } from '../../../lib/db';
import { withApi } from '../../../lib/api';
import { getSessionUser, requireRole } from '../../../lib/session';
import { NextResponse } from 'next/server';

// El programa de producción (fecha · turno · línea · formato) ahora lo define el operador
// al iniciar su calibrado. POST es idempotente: si la combinación ya existe, la devuelve.
export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user);
  const { rows } = await q(
    `SELECT p.*, l.codigo AS linea, l.nombre AS linea_nombre, f.nombre AS formato
     FROM programas p JOIN lineas l ON l.id=p.linea_id JOIN formatos f ON f.id=p.formato_id
     ORDER BY p.fecha DESC, p.turno, l.codigo`
  );
  return NextResponse.json(rows);
});

export const POST = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const { fecha, turno, linea_id, formato_id } = await req.json();
  if (!fecha || !['Turno 1', 'Turno 2'].includes(turno) || !linea_id || !formato_id)
    throw { status: 400, message: 'Complete fecha, turno, línea y formato' };
  const { rows: existing } = await q(
    `SELECT * FROM programas WHERE fecha=$1 AND turno=$2 AND linea_id=$3 AND formato_id=$4`,
    [fecha, turno, linea_id, formato_id]
  );
  if (existing[0]) return NextResponse.json({ ...existing[0], created: false });
  try {
    const { rows } = await q(
      `INSERT INTO programas (fecha, turno, linea_id, formato_id, created_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [fecha, turno, linea_id, formato_id, user.username]
    );
    return NextResponse.json({ ...rows[0], created: true });
  } catch (e) {
    if (e.code === '23505') {
      const { rows } = await q(
        `SELECT * FROM programas WHERE fecha=$1 AND turno=$2 AND linea_id=$3 AND formato_id=$4`,
        [fecha, turno, linea_id, formato_id]
      );
      return NextResponse.json({ ...rows[0], created: false });
    }
    throw e;
  }
});
