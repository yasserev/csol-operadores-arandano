// Cliente HTTP + cola offline (IndexedDB) para pesos-arandano
import { io } from './idb';

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

const OUTBOX = 'pa_outbox';

export async function enqueue(path, body, method = 'POST') {
  const store = await io();
  await new Promise((ok, err) => {
    const tx = store.transaction(OUTBOX, 'readwrite');
    tx.objectStore(OUTBOX).add({ path, body, method, ts: Date.now() });
    tx.oncomplete = ok; tx.onerror = err;
  });
  setTimeout(flush, 500);
}

export async function flush() {
  const store = await io();
  const items = await new Promise((ok) => {
    const tx = store.transaction(OUTBOX, 'readonly');
    const req = tx.objectStore(OUTBOX).getAll();
    req.onsuccess = () => ok(req.result); req.onerror = () => ok([]);
  });
  for (const it of items) {
    try {
      await api(it.path, { method: it.method || 'POST', body: it.body });
      await new Promise((ok) => {
        const tx = store.transaction(OUTBOX, 'readwrite');
        tx.objectStore(OUTBOX).delete(it.ts);
        tx.oncomplete = ok; tx.onerror = ok;
      });
    } catch { return; } // sigo offline; reintento en el próximo flush
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flush());
  window.addEventListener('load', () => flush());
}
export const today = () => new Date().toISOString().slice(0, 10);
export const nowTime = () => new Date().toTimeString().slice(0, 5);
export function rangeClass(v, min, max) {
  const n = parseFloat(v);
  return !v || isNaN(n) ? '' : n >= min && n <= max ? 'ok' : 'bad';
}
export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  location.href = '/login';
}
