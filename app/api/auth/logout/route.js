export const dynamic = 'force-dynamic';
import { getCookieName } from '../../../../lib/session';
import { withApi } from '../../../../lib/api';
import { NextResponse } from 'next/server';

export const POST = withApi(async (req) => {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(getCookieName(), '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
});
