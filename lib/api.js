import { NextResponse } from 'next/server';

export function withApi(handler) {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      const status = e?.status || 500;
      if (status >= 500) console.error('[api]', e);
      return NextResponse.json({ error: e?.message || 'Error interno' }, { status });
    }
  };
}

export const params = (req) =>
  new URL(req.url).searchParams;
