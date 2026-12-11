'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import Sheets from '../../components/sheets';

function Usuarios() {
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ username: '', password: '', full_name: '', role: 'operador' });
  const [err, setErr] = useState('');
  const [reset, setReset] = useState(null); // { username, password } de la clave recién generada
  const [busyId, setBusyId] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const load = () => api('/api/users').then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const create = async (e) => {
    e.preventDefault(); setErr('');
    try {
      await api('/api/users', { method: 'POST', body: f });
      setF({ username: '', password: '', full_name: '', role: 'operador' }); load();
    } catch (ex) { setErr(ex.message); }
  };
  const cambiarRol = async (userId, role) => {
    try { await api('/api/users', { method: 'PUT', body: { id: userId, role } }); load(); }
    catch (ex) { setErr(ex.message); }
  };
  // Genera una clave temporal en el servidor; se muestra una sola vez para entregarla.
  const resetearClave = async (u) => {
    if (!confirm(`¿Generar una clave nueva para "${u.username}"?\n\nLa clave actual dejará de funcionar y se le pedirá cambiarla en su próximo inicio de sesión.`)) return;
    setErr(''); setReset(null); setBusyId(u.id);
    try {
      const r = await api('/api/users/reset-password', { method: 'POST', body: { id: u.id } });
      setReset(r); load();
    } catch (ex) { setErr(ex.message); } finally { setBusyId(null); }
  };
  const copiarClave = async () => {
    if (!reset) return;
    try { await navigator.clipboard.writeText(reset.password); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }
    catch { setErr('No se pudo copiar; selecciona la clave manualmente.'); }
  };
  return (
    <div>
      {/* Formulario de alta: no es un inicio de sesión, así que se bloquea el
          autocompletado de credenciales guardadas por el navegador. */}
      <form onSubmit={create} className="card" autoComplete="off">
        <h2 style={{ marginTop: 0 }}>Nuevo usuario</h2>
        <div className="row">
          <div><label>Usuario</label><input name="nuevo_usuario" autoComplete="off" spellCheck={false} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required /></div>
          <div><label>Contraseña</label><input name="nuevo_usuario_password" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></div>
          <div><label>Nombre completo</label><input name="nuevo_usuario_nombre" autoComplete="off" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required /></div>
          <div>
            <label>Rol</label>
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              <option value="operador">Operador</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
        </div>
        <button style={{ marginTop: 12, width: '100%' }}>Crear usuario</button>
      </form>
      {err && <div className="msg err">{err}</div>}
      {reset && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--blue)' }}>
          <h2 style={{ marginTop: 0 }}>Clave temporal generada</h2>
          <div className="muted">
            Entrégasela a <b>{reset.username}</b>. En su próximo inicio de sesión se le pedirá cambiarla. Solo se muestra ahora.
          </div>
          <div className="row" style={{ alignItems: 'flex-end', marginTop: 10 }}>
            <div style={{ flex: 'none' }}>
              <label>Usuario</label>
              <div style={{ fontFamily: 'monospace', padding: '8px 12px' }}>{reset.username}</div>
            </div>
            <div style={{ flex: 'none' }}>
              <label>Clave temporal</label>
              <div style={{ fontFamily: 'monospace', fontSize: '1.15rem', letterSpacing: 2, background: 'var(--card2)', padding: '8px 12px', borderRadius: 8, userSelect: 'all' }}>
                {reset.password}
              </div>
            </div>
            <div style={{ flex: 'none' }}>
              <button type="button" className="btn-outline" onClick={copiarClave}>{copiado ? 'Copiado ✓' : 'Copiar'}</button>
            </div>
            <div style={{ flex: 'none' }}>
              <button type="button" className="btn-outline" onClick={() => { setReset(null); setCopiado(false); }}>Ocultar</button>
            </div>
          </div>
        </div>
      )}
      <h2>Usuarios registrados</h2>
      <div className="card">
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>{u.username}</td><td>{u.full_name}</td>
                  <td>
                    <select style={{ minWidth: 130, padding: '4px 8px', fontSize: '.78rem' }} value={u.role}
                      onChange={(e) => cambiarRol(u.id, e.target.value)}>
                      <option value="operador">Operador</option>
                      <option value="admin">Administrador</option>
                    </select>
                  </td>
                  <td>
                    {u.active ? <span className="tag ok">Activo</span> : <span className="tag bad">Inactivo</span>}
                    {u.must_change_password && <span className="tag" style={{ background: 'rgba(217,119,6,.14)', color: '#b45309' }} title="Debe cambiar la clave al ingresar">Clave temporal</span>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn-outline" style={{ padding: '4px 8px', fontSize: '.75rem' }}
                      onClick={async () => { try { await api('/api/users', { method: 'PUT', body: { id: u.id, active: !u.active } }); load(); } catch (ex) { setErr(ex.message); } }}>
                      {u.active ? 'Desactivar' : 'Activar'}
                    </button>
                    <button className="btn-outline" style={{ padding: '4px 8px', fontSize: '.75rem', marginLeft: 6 }}
                      disabled={busyId === u.id || !u.active}
                      title={u.active ? 'Genera una clave nueva y obliga a cambiarla al ingresar' : 'Active el usuario para poder resetear su clave'}
                      onClick={() => resetearClave(u)}>
                      {busyId === u.id ? 'Generando…' : 'Resetear clave'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function Admin() {
  const [tab, setTab] = useState('datos');
  const item = (t, label) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>;
  return (
    <div>
      <h1>Administración</h1>
      <div className="tabs">
        {item('datos', 'Datos')}
        {item('usuarios', 'Usuarios')}
      </div>
      {tab === 'usuarios' ? <Usuarios /> : <Sheets />}
    </div>
  );
}
