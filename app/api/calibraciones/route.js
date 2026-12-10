export const dynamic = 'force-dynamic';
import { q } from '../../../lib/db';
import { withApi, params } from '../../../lib/api';
import { getSessionUser, requireRole } from '../../../lib/session';
import { NextResponse } from 'next/server';

// POST crea o actualiza datos generales del calibrado de un programa
export const POST = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);
  const body = await req.json();
  const { programa_id, controlador_id, peso_objetivo, peso_min, peso_max } = body;
  for (const v of [peso_objetivo, peso_min, peso_max]) {
    const n = parseFloat(v);
    if (isNaN(n) || n <= 0) throw { status: 400, message: 'Los pesos deben ser números positivos' };
  }
  if (parseFloat(peso_min) >= parseFloat(peso_max))
    throw { status: 400, message: 'El peso mínimo debe ser menor al máximo' };
  const { rows: prog } = await q('SELECT id, linea_id FROM programas WHERE id=$1', [programa_id]);
  if (!prog[0]) throw { status: 404, message: 'Programa no encontrado' };
  const { rows } = await q(
    `INSERT INTO calibraciones (programa_id, controlador_id, peso_objetivo, peso_min, peso_max, created_by)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (programa_id) DO UPDATE SET controlador_id=$2, peso_objetivo=$3, peso_min=$4, peso_max=$5
     RETURNING *`,
    [programa_id, controlador_id || null, peso_objetivo, peso_min, peso_max, user.username]
  );
  return NextResponse.json(rows[0]);
});

export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user);
  const programa_id = params(req).get('programa_id');
  if (!programa_id) throw { status: 400, message: 'Falta programa_id' };
  const { rows: prog } = await q('SELECT p.*, l.codigo AS linea_codigo FROM programas p JOIN lineas l ON l.id=p.linea_id WHERE p.id=$1', [programa_id]);
  if (!prog[0]) throw { status: 404, message: 'Programa no encontrado' };
  const { rows: cal } = await q('SELECT * FROM calibraciones WHERE programa_id=$1', [programa_id]);
  const calibracion = cal[0] || null;
  const { rows: configs } = calibracion
    ? await q(
        `SELECT c.id AS config_id, c.pesometro_id, c.tipo, c.vibrado_fino, c.vibrado_rapido, c.fusion_auto, c.confirmado,
                (SELECT COUNT(*)::int FROM muestreos_calibracion m WHERE m.config_pesometro_id=c.id) AS n_muestreos
         FROM config_pesometro c WHERE c.calibracion_id=$1 ORDER BY c.id`,
        [calibracion.id]
      )
    : [[]];
  const { rows: pesometros } = await q(
    'SELECT p.id, p.codigo, p.linea_id FROM pesometros p WHERE p.linea_id=$1 ORDER BY p.codigo',
    [prog[0].linea_id]
  );
  return NextResponse.json({ programa: prog[0], calibracion, pesometros, configs });
});
