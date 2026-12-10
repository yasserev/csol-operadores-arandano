import './globals.css';
import Nav from '../components/nav';

export const metadata = {
  title: 'Pesos Arándano',
  description: 'Programa de producción y calibrado de pesómetros',
  manifest: '/manifest.webmanifest',
};

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>
        <Nav />
        <div className="container">{children}</div>
        <footer style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '.75rem', padding: '30px 0' }}>
          Camposol · Pesos Arándano
        </footer>
      </body>
    </html>
  );
}

export const viewport = { themeColor: '#f1f5f9' };
