'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/client';

// Página de entrada: resuelve el módulo según el rol. Sin conexión usa la
// última sesión guardada en el dispositivo para poder abrir la app offline.
export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const go = (u) => {
      if (!u) return router.replace('/login');
      if (u.role === 'admin') return router.replace('/administracion');
      if (u.role === 'operador') return router.replace('/calibraciones');
      return router.replace('/login');
    };
    api('/api/auth/me')
      .then((u) => {
        try { localStorage.setItem('pa_user', JSON.stringify(u)); } catch {}
        go(u);
      })
      .catch(() => {
        try {
          const cached = localStorage.getItem('pa_user');
          if (cached) return go(JSON.parse(cached));
        } catch {}
        router.replace('/login');
      });
  }, [router]);

  return <div className="muted" style={{ padding: 24 }}>Cargando…</div>;
}
