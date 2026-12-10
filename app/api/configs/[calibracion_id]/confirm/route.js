export const dynamic = 'force-dynamic';
import { q } from '../../../../../lib/db';
import { withApi, params } from '../../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../../lib/session';
import { NextResponse } from 'next/server';

// POST confirma (valida) la configuración de un pesómetro
export const POST = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const configId = parseInt(params(req).get('config_id'));
  if (!Number.isInteger(configId) || configId <= 0)
    throw { status: 400, message: 'Falta config_id válido' };
  const { rows } = await q('SELECT id FROM config_pesometro WHERE id=$1', [configId]);
  if (!rows[0]) throw { status: 404, message: 'Configuración no encontrada' };
  await q('UPDATE config_pesometro SET confirmado=TRUE WHERE id=$1', [configId]);
  return NextResponse.json({ ok: true });
});
