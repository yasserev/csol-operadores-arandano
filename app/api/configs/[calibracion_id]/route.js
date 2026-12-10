export const dynamic = 'force-dynamic';
import { q } from '../../../../lib/db';
import { withApi, params } from '../../../../lib/api';
import { getSessionUser, requireRole } from '../../../../lib/session';
import { NextResponse } from 'next/server';

// Ruta: /api/configs/[calibracion_id]
//  POST → registra configuración de un pesómetro (inicial o corrección). Body: {pesometro_id, vibrado_*, fusion_auto}
//         Query opcional: ?config_id= → GET muestreos de esa config
export const POST = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const calibracion_id = parseInt(ctx.params.calibracion_id);
  if (!Number.isInteger(calibracion_id) || calibracion_id <= 0)
    throw { status: 400, message: 'calibracion_id inválido' };
  const { pesometro_id, vibrado_fino, vibrado_rapido, fusion_auto } = await req.json();
  if (!Number.isInteger(parseInt(pesometro_id)) || parseInt(pesometro_id) <= 0)
    throw { status: 400, message: 'Falta pesometro_id válido' };
  const vals = [vibrado_fino, vibrado_rapido, fusion_auto].map(parseFloat);
  if (vals.some((v) => isNaN(v) || v < 0))
    throw { status: 400, message: 'Los valores de vibrado/fusión deben ser números ≥ 0' };
  const { rows: cal } = await q('SELECT id FROM calibraciones WHERE id=$1', [calibracion_id]);
  if (!cal[0]) throw { status: 404, message: 'Calibración no encontrada' };
  const { rows: pesom } = await q('SELECT id FROM pesometros WHERE id=$1', [pesometro_id]);
  if (!pesom[0]) throw { status: 404, message: 'Pesómetro no encontrado' };
  const { rows: prev } = await q(
    "SELECT tipo, confirmado FROM config_pesometro WHERE calibracion_id=$1 AND pesometro_id=$2 ORDER BY id",
    [calibracion_id, pesometro_id]
  );
  const init = prev.find((r) => r.tipo === 'inicial');
  const corr = prev.find((r) => r.tipo === 'correccion');
  // Regla: 1 config inicial + 1 corrección. La corrección no confirmada puede sobrescribirse.
  let tipo;
  if (!init) tipo = 'inicial';
  else if (!corr || !corr.confirmado) tipo = 'correccion';
  else throw { status: 403, message: 'Este pesómetro ya está confirmado (1 inicial + 1 corrección). No se admite más configuraciones.' };
  if (corr && !corr.confirmado) {
    await q(
      'DELETE FROM config_pesometro WHERE id=(SELECT id FROM config_pesometro WHERE calibracion_id=$1 AND pesometro_id=$2 AND tipo=$3)',
      [calibracion_id, pesometro_id, 'correccion']
    );
  }
  const { rows } = await q(
    `INSERT INTO config_pesometro (calibracion_id, pesometro_id, tipo, vibrado_fino, vibrado_rapido, fusion_auto, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [calibracion_id, pesometro_id, tipo, ...vals, user.username]
  );
  return NextResponse.json(rows[0]);
});

export const GET = withApi(async (req, ctx) => {
  const user = await getSessionUser(req);
  requireRole(user);
  const cfgId = params(req).get('config_id');
  if (cfgId) {
    const cid = parseInt(cfgId);
    if (!Number.isInteger(cid) || cid <= 0) throw { status: 400, message: 'config_id inválido' };
    const { rows: m } = await q(
      'SELECT * FROM muestreos_calibracion WHERE config_pesometro_id=$1 ORDER BY id DESC LIMIT 5',
      [cid]
    );
    return NextResponse.json({ muestreos: m });
  }
  const calibracion_id = parseInt(ctx.params.calibracion_id);
  const pesometro_id = parseInt(params(req).get('pesometro_id'));
  if (!Number.isInteger(calibracion_id) || calibracion_id <= 0)
    throw { status: 400, message: 'calibracion_id inválido' };
  if (!Number.isInteger(pesometro_id) || pesometro_id <= 0)
    throw { status: 400, message: 'Falta pesometro_id válido' };
  const { rows: configs } = await q(
    `SELECT c.*,
            (SELECT COUNT(*)::int FROM muestreos_calibracion m WHERE m.config_pesometro_id=c.id) AS n_muestreos,
            (SELECT m.valores FROM muestreos_calibracion m WHERE m.config_pesometro_id=c.id ORDER BY m.id DESC LIMIT 1) AS ultimo_muestreo
     FROM config_pesometro c WHERE c.calibracion_id=$1 AND pesometro_id=$2 ORDER BY c.id`,
    [calibracion_id, pesometro_id]
  );
  let muestreos = [];
  if (configs.length) {
    ({ rows: muestreos } = await q(
      'SELECT * FROM muestreos_calibracion WHERE config_pesometro_id=$1 ORDER BY id DESC LIMIT 5',
      [configs[configs.length - 1].id]
    ));
  }
  return NextResponse.json({ configs, muestreos });
});
