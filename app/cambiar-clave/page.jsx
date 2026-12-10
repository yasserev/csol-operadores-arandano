'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, logout } from '../../lib/client';

export default function CambiarClave() {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [user, setUser] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    api('/api/auth/me').then(setUser).catch(() => { location.href = '/login'; });
  }, []);

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    if (p1 !== p2) { setErr('Las claves no coinciden'); setBusy(false); return; }
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { password: p1 } });
      setOk('Clave actualizada ✓ Redirigiendo…');
      setTimeout(() => {
        router.replace({ operador: '/calibraciones', admin: '/administracion' }[user.role] || '/login');
        router.refresh();
      }, 800);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-bg" />
      <form className="login-card" onSubmit={submit}>
        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: '2rem' }}>🔐</div>
          <h1 style={{ margin: '6px 0 2px' }}>Cambia tu clave</h1>
          <div className="muted">
            {user ? `${user.full_name} (@${user.username})` : ''} — por seguridad, define una clave propia antes de continuar.
          </div>
        </div>
        <label>Nueva clave (mín. 6 caracteres)</label>
        <input type="password" value={p1} onChange={(e) => setP1(e.target.value)} autoComplete="new-password" required minLength={6} />
        <label>Repite la nueva clave</label>
        <input type="password" value={p2} onChange={(e) => setP2(e.target.value)} autoComplete="new-password" required minLength={6} />
        {err && <div className="msg err">{err}</div>}
        {ok && <div className="msg ok">{ok}</div>}
        <button style={{ width: '100%', marginTop: 16 }} disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar nueva clave'}
        </button>
        <button type="button" className="btn-outline" style={{ width: '100%', marginTop: 10 }} onClick={logout}>
          Cerrar sesión
        </button>
      </form>
    </div>
  );
}
