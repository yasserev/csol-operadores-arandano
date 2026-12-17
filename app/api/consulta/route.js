export const dynamic = 'force-dynamic';
import { q } from '../../../lib/db';
import { withApi, params } from '../../../lib/api';
import { getSessionUser, requireRole } from '../../../lib/session';
import { NextResponse } from 'next/server';

// Consulta de programas por fecha y línea.
// Devuelve cada formato (programa) con sus datos generales, los pesómetros de la
// línea, sus configuraciones (inicial y/o corrección) y los muestreos de cada una.
export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  requireRole(user, ['operador', 'admin']);

  const qsp = params(req);
  const fecha = (qsp.get('fecha') || '').slice(0, 10);
  const lineaId = Number(qsp.get('linea_id'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha))
    throw { status: 400, message: 'Seleccione una fecha válida' };
  if (!Number.isInteger(lineaId) || lineaId <= 0)
    throw { status: 400, message: 'Seleccione una línea' };

  const { rows: lineaRows } = await q('SELECT id, codigo, nombre FROM lineas WHERE id=$1', [lineaId]);
  if (!lineaRows[0]) throw { status: 404, message: 'Línea no encontrada' };
  const linea = lineaRows[0];

  const { rows: progs } = await q(
    `SELECT p.id, to_char(p.fecha,'YYYY-MM-DD') AS fecha, p.turno,
            p.formato_id, f.nombre AS formato,
            p.created_by AS creado_por,
            cal.id AS calibracion_id, cal.controlador_id,
            ctl.nombre AS controlador,
            cal.peso_objetivo::float8 AS peso_objetivo,
            cal.peso_min::float8 AS peso_min,
            cal.peso_max::float8 AS peso_max,
            cal.created_by AS calibracion_por
       FROM programas p
       JOIN formatos f ON f.id = p.formato_id
       LEFT JOIN calibraciones cal ON cal.programa_id = p.id
       LEFT JOIN controladores ctl ON ctl.id = cal.controlador_id
      WHERE p.fecha = $1 AND p.linea_id = $2
      ORDER BY p.turno, f.nombre, p.id`,
    [fecha, lineaId]
  );

  const { rows: configs } = await q(
    `SELECT c.id, cal.programa_id, c.pesometro_id, pm.codigo AS pesometro,
            c.tipo,
            c.vibrado_fino::float8 AS vibrado_fino,
            c.vibrado_rapido::float8 AS vibrado_rapido,
            c.fusion_auto::float8 AS fusion_auto,
            c.confirmado,
            c.created_by AS creado_por,
            to_char(c.created_at,'YYYY-MM-DD HH24:MI') AS creado_en,
            m.id AS muestreo_id,
            COALESCE(m.valores, '[]'::jsonb) AS valores,
            m.created_by AS muestreo_por,
            to_char(m.created_at,'YYYY-MM-DD HH24:MI') AS muestreado_en
       FROM config_pesometro c
       JOIN calibraciones cal ON cal.id = c.calibracion_id
       JOIN programas p ON p.id = cal.programa_id
       JOIN pesometros pm ON pm.id = c.pesometro_id
       LEFT JOIN muestreos_calibracion m ON m.config_pesometro_id = c.id
      WHERE p.fecha = $1 AND p.linea_id = $2
      ORDER BY c.tipo DESC, c.id`,
    [fecha, lineaId]
  );

  const { rows: pesometros } = await q(
    'SELECT id, codigo FROM pesometros WHERE linea_id=$1 ORDER BY codigo',
    [lineaId]
  );
  const sortedPes = [...pesometros].sort((a, b) =>
    String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true, sensitivity: 'base' })
  );

  const configsByProg = new Map();
  for (const c of configs) {
    if (!configsByProg.has(c.programa_id)) configsByProg.set(c.programa_id, []);
    configsByProg.get(c.programa_id).push(c);
  }

  const programas = progs.map((p) => {
    const cfgs = configsByProg.get(p.id) || [];
    const pesometrosOut = sortedPes.map((pm) => {
      const mine = cfgs
        .filter((c) => Number(c.pesometro_id) === Number(pm.id))
        .sort((a, b) => (a.tipo === 'inicial' ? -1 : 1) - (b.tipo === 'inicial' ? -1 : 1) || a.id - b.id)
        .map((c) => ({
          id: c.id,
          tipo: c.tipo,
          vibrado_fino: c.vibrado_fino,
          vibrado_rapido: c.vibrado_rapido,
          fusion_auto: c.fusion_auto,
          confirmado: c.confirmado,
          creado_por: c.creado_por,
          creado_en: c.creado_en,
          muestreo: c.muestreo_id
            ? {
                id: c.muestreo_id,
                valores: Array.isArray(c.valores) ? c.valores : [],
                creado_por: c.muestreo_por,
                creado_en: c.muestreado_en,
              }
            : null,
        }));
      return { id: pm.id, codigo: pm.codigo, configs: mine };
    });
    return {
      id: p.id,
      fecha: p.fecha,
      turno: p.turno,
      formato: p.formato,
      creado_por: p.creado_por,
      calibracion: p.calibracion_id
        ? {
            id: p.calibracion_id,
            controlador: p.controlador,
            peso_objetivo: p.peso_objetivo,
            peso_min: p.peso_min,
            peso_max: p.peso_max,
            creado_por: p.calibracion_por,
          }
        : null,
      pesometros: pesometrosOut,
    };
  });

  return NextResponse.json({ fecha, linea, programas });
});
