import { Suspense } from 'react';
import { AccountForm } from '@/components/account/account-form';

export default function Page() {
  return <Suspense fallback={null}><AccountForm mode="forgot-password" /></Suspense>;
}
