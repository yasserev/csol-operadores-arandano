export const dynamic = 'force-dynamic';
import { getSessionUser } from '../../../../lib/session';
import { withApi } from '../../../../lib/api';
import { q } from '../../../../lib/db';
import { NextResponse } from 'next/server';

export const GET = withApi(async (req) => {
  const user = await getSessionUser(req);
  if (!user) throw { status: 401, message: 'No autenticado' };
  const { rows } = await q('SELECT puesto FROM users WHERE id=$1', [user.id]);
  return NextResponse.json({ ...user, puesto: rows[0]?.puesto || '' });
});
