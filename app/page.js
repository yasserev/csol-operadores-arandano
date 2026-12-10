import { headers } from 'next/headers';
import { getSessionUser } from '../lib/session';
import { redirect } from 'next/navigation';

export default async function Home() {
  const user = await getSessionUser({ headers: headers() });
  if (!user) redirect('/login');
  redirect({ operador: '/calibraciones', admin: '/administracion' }[user.role] || '/login');
}
