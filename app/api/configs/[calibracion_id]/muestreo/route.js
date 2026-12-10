export const dynamic = 'force-dynamic';
import { q } from '../../../../../lib/db';
import { withApi, params } from '../../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../../lib/session';
import { NextResponse } from 'next/server';

// POST guarda 10 pesos de muestreo del clamshell de una configuración (query: calibracion_id, config_id)
export const POST = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const configId = parseInt(params(req).get('config_id'));
  if (!Number.isInteger(configId) || configId <= 0)
    throw { status: 400, message: 'Falta config_id válido' };
  const { valores } = await req.json();
  if (!Array.isArray(valores) || valores.length !== 10)
    throw { status: 400, message: 'Se requieren 10 valores de muestreo' };
  const nums = valores.map((v) => (v === '' ? null : parseFloat(v)));
  if (nums.some((n) => n !== null && (isNaN(n) || n < 0)))
    throw { status: 400, message: 'Valores inválidos' };
  if (nums.every((n) => n === null)) throw { status: 400, message: 'Registre al menos un peso' };
  const check = await q(
    'SELECT id, confirmado FROM config_pesometro WHERE id=$1',
    [configId]
  );
  if (!check.rows[0]) throw { status: 404, message: 'Configuración no encontrada' };
  if (check.rows[0].confirmado)
    throw { status: 403, message: 'Esta configuración está confirmada; registre una corrección si necesita nuevos muestreos' };
  // Una configuración tiene una sola ronda de muestreos: si ya existe, se reemplaza.
  const { rows } = await q(
    `INSERT INTO muestreos_calibracion (config_pesometro_id, valores, created_by)
     VALUES ($1,$2,$3)
     ON CONFLICT (config_pesometro_id)
     DO UPDATE SET valores=$2, created_by=$3, created_at=NOW()
     RETURNING *`,
    [configId, JSON.stringify(nums), user.username]
  );
  return NextResponse.json(rows[0]);
});
