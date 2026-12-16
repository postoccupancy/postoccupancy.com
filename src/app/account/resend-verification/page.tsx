'use client';
import { PageHeader } from '@/layouts/docs/header';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Card, Stack, TextField, Typography } from '@mui/material';
import { authClient } from '@/lib/auth/client';

export default function Page() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    try {
      await authClient.sendVerificationEmail({ email, callbackURL: '/account/verified' });
      setSent(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <><PageHeader title="Verify your email" section="Account"/><Box sx={{ maxWidth: 480, mx: 'auto', px: 3, py: 8 }}>
    <Card variant="outlined" sx={{ p: 3 }}>
      <Stack spacing={2} component="form" onSubmit={submit}>
        
        {sent ? <Alert severity="info">If your account requires verification, check your inbox for a link.</Alert> : <>
          <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          <Button type="submit" variant="contained" disabled={busy}>Send verification link</Button>
        </>}
        {error && <Alert severity="error">Unable to send request. Try again.</Alert>}
        <Button component={Link} href="/account/sign-in">Sign in</Button>
      </Stack>
    </Card>
  </Box></>;
}
