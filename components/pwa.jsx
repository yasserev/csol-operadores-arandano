'use client';
import { useEffect } from 'react';

// Registra el service worker y captura el evento de instalación de la PWA
// antes de que aparezca el botón (que solo se monta con la sesión iniciada).
export default function PwaSetup() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    const onPrompt = (e) => {
      e.preventDefault();
      window.__paInstallPrompt = e;
      window.dispatchEvent(new Event('pa-install-ready'));
    };
    const onInstalled = () => {
      window.__paInstallPrompt = null;
      window.dispatchEvent(new Event('pa-install-ready'));
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  return null;
}
