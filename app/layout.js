import './globals.css';
import Nav from '../components/nav';
import PwaSetup from '../components/pwa';

export const metadata = {
  title: 'Pesos Arándano',
  description: 'Programa de producción y calibrado de pesómetros',
  manifest: '/manifest.webmanifest',
  applicationName: 'Pesos Arándano',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Pesos' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>
        <PwaSetup />
        <Nav />
        <div className="container">{children}</div>
        <footer style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '.75rem', padding: '30px 0' }}>
          Camposol · Pesos Arándano
        </footer>
      </body>
    </html>
  );
}

export const viewport = {
  themeColor: '#3b5bdb',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

