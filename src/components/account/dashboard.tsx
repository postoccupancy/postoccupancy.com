'use client';
import { PageHeader } from '@/layouts/docs/header';
import NextLink from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Card, Stack, Typography } from '@mui/material';
import { authClient } from '@/lib/auth/client';

export function AccountDashboard({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error('Unable to sign out.');
      router.replace('/account/sign-in');
      router.refresh();
    } catch {
      setError('Unable to sign out. Please try again.');
    } finally { setBusy(false); }
  }
  return <><PageHeader title="Your account" section="Account"/><Box sx={{ maxWidth: 800, mx: 'auto', px: 3, py: 8 }}>
    <Stack spacing={3}>
      
      <Card variant="outlined" sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h6">Profile</Typography>
          <Typography>{name}</Typography>
          <Typography color="text.secondary">{email}</Typography>
          <Typography color="success.main">Email verified</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <Button variant="outlined" disabled={busy} onClick={signOut} sx={{ alignSelf: 'flex-start' }}>Sign out</Button>
        </Stack>
      </Card>
      <Button component={NextLink} href="/account/sketches" variant="outlined">My Sketches</Button><Typography color="text.secondary">Learning progress and environments will be added in future updates.</Typography>
    </Stack>
  </Box></>;
}
