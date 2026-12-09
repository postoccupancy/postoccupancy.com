import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth/server';
import { SketchLibrary } from '@/components/sketches/sketch-library';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session?.user.emailVerified) redirect('/account/sign-in');
  return <SketchLibrary />;
}
