'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { api, logout } from '../lib/client';
import InstallButton from './install';

export default function Nav() {
  const [user, setUser] = useState(null);
  const [online, setOnline] = useState(true);
  const pathname = usePathname();
  const [path, setPath] = useState('/');

  useEffect(() => {
    setPath(window.location.pathname);
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // re-consultar la sesión en cada cambio de ruta (al navegar como cliente el
    // componente no se remonta y la sesión puede haber cambiado).
    // Sin conexión se usa la última sesión guardada en el dispositivo.
    api('/api/auth/me')
      .then((u) => { setUser(u); try { localStorage.setItem('pa_user', JSON.stringify(u)); } catch {} })
      .catch(() => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          try {
            const cached = localStorage.getItem('pa_user');
            setUser(cached ? JSON.parse(cached) : null);
          } catch { setUser(null); }
        } else {
          setUser(null);
        }
      });
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [pathname]);

  if (!user) return null;
  const roleLinks = {
    operador: [['/calibraciones', 'Calibrado'], ['/consulta', 'Consulta']],
    admin: [['/administracion', 'Administración'], ['/consulta', 'Consulta']],
  };
  const links = roleLinks[user.role] ? [...roleLinks[user.role]] : [];
  if (user.role === 'admin') {
    links.unshift(['/reportes', 'Dashboard']);
  }

  return (
    <nav className="nav">
      <span style={{ flex: 'none', padding: '8px 10px', fontWeight: 700, color: 'var(--blue)' }}>🔵 Pesos</span>
      {links.map(([href, label]) => (
        <Link key={href} href={href} className={path.startsWith(href) ? 'on' : ''}>{label}</Link>
      ))}
      <span style={{ flex: 1 }} />
      <span className="pill nav-user" title={user.role}>{user.full_name || user.username} · {user.role === 'admin' ? 'Administrador' : 'Operador'}</span>
      {!online && <span className="tag bad" style={{ flex: 'none', alignSelf: 'center' }}>🔴 offline</span>}
      <InstallButton />
      <button className="btn-outline nav-icon" style={{ flex: 'none' }} onClick={() => (window.location.href = '/cambiar-clave')} title="Cambiar mi clave" aria-label="Cambiar mi clave">🔑</button>
      <button className="btn-outline" style={{ flex: 'none' }} onClick={logout}>Salir</button>
    </nav>
  );
}
