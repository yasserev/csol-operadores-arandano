// Cliente HTTP simple para las pantallas que requieren conexión
// (administración, dashboard, login). El flujo del operador usa lib/offline.js.

export async function api(path, opts = {}) {
  if (typeof navigator !== 'undefined' && !navigator.onLine)
    throw new Error('Sin conexión. Esta sección requiere internet.');
  let res;
  try {
    res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new Error('Sin conexión. Verifica tu red e inténtalo de nuevo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

export const today = () => new Date().toISOString().slice(0, 10);
export const nowTime = () => new Date().toTimeString().slice(0, 5);

export function rangeClass(v, min, max) {
  const n = parseFloat(v);
  return !v || isNaN(n) ? '' : n >= min && n <= max ? 'ok' : 'bad';
}

export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  try { localStorage.removeItem('pa_user'); } catch {}
  location.href = '/login';
}
