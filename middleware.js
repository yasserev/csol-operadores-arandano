// Protección de rutas a nivel de servidor: verifica la sesión (HMAC) y el rol
// antes de renderizar las páginas, sin depender de validaciones client-side.
import { NextResponse } from 'next/server';

export const config = {
  matcher: ['/administracion/:path*', '/calibraciones/:path*', '/consulta/:path*', '/reportes/:path*', '/cambiar-clave'],
};

const HOME = { admin: '/administracion', operador: '/calibraciones' };
// módulo → roles permitidos
const ACCESS = {
  administracion: ['admin'],
  calibraciones: ['operador', 'admin'],
  consulta: ['operador', 'admin'],
  reportes: ['admin'],
};

function b64urlDecode(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
}

function b64urlEncode(bytes) {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function verifyToken(token) {
  try {
    const [payload, sig] = token.split('.');
    const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'dev-secret-cambiar');
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
    if (b64urlEncode(mac) !== sig) return null;
    const d = JSON.parse(new TextDecoder().decode(new Uint8Array(b64urlDecode(payload))));
    if (typeof d.exp !== 'number' || d.exp < Date.now()) return null;
    return d;
  } catch {
    return null;
  }
}

export async function middleware(req) {
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.match(/pa_session=([^;]+)/);
  const session = m ? await verifyToken(decodeURIComponent(m[1])) : null;
  if (!session) return Response.redirect(new URL('/login', req.url), 307);

  const pathname = req.nextUrl.pathname;

  // Clave temporal (creada o reseteada por un administrador): solo se permite cambiarla.
  if (session.mcp) {
    if (pathname !== '/cambiar-clave') return Response.redirect(new URL('/cambiar-clave', req.url), 307);
    return NextResponse.next();
  }
  // Cambio voluntario de clave.
  if (pathname === '/cambiar-clave') return NextResponse.next();

  const pathRole = ACCESS[req.nextUrl.pathname.split('/')[1]];
  if (!pathRole || !pathRole.includes(session.role)) {
    // rol equivocado (o rol ya retirado: jefe/pesador/reporte/creador) → su pantalla o login
    return Response.redirect(new URL(HOME[session.role] || '/login', req.url), 307);
  }
  return NextResponse.next();
}
