let dbp;
function open() {
  if (!dbp)
    dbp = new Promise((ok, err) => {
      const req = indexedDB.open('pa', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('pa_outbox', { keyPath: 'ts' });
      req.onsuccess = () => ok(req.result);
      req.onerror = () => err(req.error);
    });
  return dbp;
}
export async function io() {
  const db = await open();
  return { transaction: (name, mode) => db.transaction(name, mode) };
}
export async function outboxCount() {
  try {
    const store = await io();
    return await new Promise((ok) => {
      const req = store.transaction('pa_outbox').objectStore('pa_outbox').count();
      req.onsuccess = () => ok(req.result); req.onerror = () => ok(0);
    });
  } catch { return 0; }
}
