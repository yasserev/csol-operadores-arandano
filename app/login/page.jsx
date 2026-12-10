'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/client';

export default function Login() {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const MODULE = { operador: '/calibraciones', admin: '/administracion' };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const { user } = await api('/api/auth/login', { method: 'POST', body: { username: u, password: p } });
      if (user.must_change_password) {
        router.replace('/cambiar-clave'); // primer inicio: forzar cambio de clave
      } else {
        router.replace(MODULE[user.role] || '/login'); // módulo según rol
      }
      router.refresh();
    } catch (ex) {
      setErr(ex.message); setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-bg" />
      <form className="login-card" onSubmit={submit}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: '2.2rem' }}>🔵</div>
          <h1 style={{ margin: '6px 0 2px' }}>Pesos Arándano</h1>
          <div className="muted">Calibrado de pesómetros · Camposol</div>
        </div>
        <label>Usuario</label>
        <input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" required />
        <label>Contraseña</label>
        <input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required />
        {err && <div className="msg err">{err}</div>}
        <button style={{ width: '100%', marginTop: 18 }} disabled={busy}>
          {busy ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      <div className="login-brand">Camposol · Planta Chao</div>
    </div>
  );
}
