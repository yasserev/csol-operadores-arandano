'use client';
import { useEffect, useState } from 'react';

export default function InstallButton() {
  const [evt, setEvt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [hint, setHint] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    try {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      setInstalled(standalone);
      setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    } catch {}
    if (window.__paInstallPrompt) setEvt(window.__paInstallPrompt);
    const onReady = () => { setEvt(window.__paInstallPrompt || null); setInstalled(false); };
    window.addEventListener('pa-install-ready', onReady);
    const onInstalled = () => { setInstalled(true); setEvt(null); setHint(false); };
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('pa-install-ready', onReady);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  const install = async () => {
    const prompt = evt || window.__paInstallPrompt;
    if (prompt) {
      prompt.prompt();
      const choice = await prompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') setInstalled(true);
      window.__paInstallPrompt = null;
      setEvt(null);
      return;
    }
    setHint(true);
  };

  return (
    <>
      <button type="button" className="btn-outline nav-icon" onClick={install} title="Instalar la app en este dispositivo" aria-label="Instalar app">📲</button>
      {hint && (
        <div className="modal-bg" onClick={() => setHint(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Instalar la app</h2>
            {ios ? (
              <ol className="muted" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
                <li>Abre esta página en <b>Safari</b>.</li>
                <li>Toca el botón <b>Compartir</b> (□↑).</li>
                <li>Elige <b>«Añadir a pantalla de inicio»</b>.</li>
                <li>Toca <b>«Añadir»</b>.</li>
              </ol>
            ) : (
              <p className="muted" style={{ lineHeight: 1.6 }}>
                Abre el menú del navegador (⋮) y elige <b>«Instalar app»</b> o
                <b> «Añadir a la pantalla de inicio»</b>.
              </p>
            )}
            <button type="button" style={{ width: '100%', marginTop: 10 }} onClick={() => setHint(false)}>Entendido</button>
          </div>
        </div>
      )}
    </>
  );
}
