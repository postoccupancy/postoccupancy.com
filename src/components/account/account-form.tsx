'use client';
import { PageHeader } from '@/layouts/docs/header';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Box, Button, Card, Stack, TextField, Typography } from '@mui/material';
import { authClient } from '@/lib/auth/client';

type Mode = 'sign-in' | 'register' | 'forgot-password' | 'reset-password' | 'verified';

export function AccountForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const token = params.get('token');
  const invalidLink = Boolean(params.get('error')) || (mode === 'reset-password' && !token);
  const titles = { 'sign-in': 'Sign in', register: 'Create an account', 'forgot-password': 'Reset your password', 'reset-password': 'Choose a new password', verified: 'Email verification' };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'register') {
        const result = await authClient.signUp.email({ name, email, password, callbackURL: '/account/verified' });
        if (result.error) throw new Error(result.error.message || 'Registration failed.');
        setMessage('Check your inbox for a verification link.');
      } else if (mode === 'sign-in') {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.message || 'Sign-in failed.');
        router.replace('/account');
        router.refresh();
      } else if (mode === 'forgot-password') {
        const result = await authClient.requestPasswordReset({ email, redirectTo: '/account/reset-password' });
        if (result.error) throw new Error('Unable to request a reset. Please try again.');
        setMessage('If an account exists for that email, a reset link will be sent.');
      } else if (mode === 'reset-password' && token) {
        const result = await authClient.resetPassword({ newPassword: password, token });
        if (result.error) throw new Error(result.error.message || 'Unable to reset password.');
        setMessage('Password updated. You can now sign in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <><PageHeader title={titles[mode]} section="Account"/><Box sx={{ maxWidth: 480, mx: 'auto', px: 3, py: { xs: 8, md: 10 } }}>
    <Card variant="outlined" sx={{ p: { xs: 3, sm: 4 } }}>
      <Stack spacing={3}>
        
        {mode === 'register' && <Typography color="text.secondary">Create a personal workspace for your Post Occupancy account.</Typography>}
        {invalidLink && <Alert severity="error">This link is invalid or expired. Request a new link or contact support.</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {message && <Alert severity="success">{message}</Alert>}
        {mode === 'verified' ? <>
          {!invalidLink && <Typography>Continue to sign in. If verification did not succeed, request another verification email below.</Typography>}
          <Button component={Link} href="/account/sign-in" variant="contained">Sign in</Button>
          <Button component={Link} href="/account/resend-verification">Request verification email</Button>
        </> : !invalidLink && !message && <Stack component="form" spacing={2} onSubmit={submit}>
          {mode === 'register' && <TextField label="Name" autoComplete="name" required value={name} onChange={e => setName(e.target.value)} />}
          {mode !== 'reset-password' && <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />}
          {mode !== 'forgot-password' && <TextField label="Password" type="password" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} required value={password} onChange={e => setPassword(e.target.value)} slotProps={{ htmlInput: { minLength: mode === 'sign-in' ? undefined : 8 } }} />}
          <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Please wait…' : mode === 'forgot-password' ? 'Send reset link' : titles[mode]}</Button>
        </Stack>}
        {mode !== 'verified' && <Stack spacing={1}>
          {mode !== 'sign-in' && <Button component={Link} href="/account/sign-in">Sign in</Button>}
          {mode === 'sign-in' && <>
            <Button component={Link} href="/account/register">Create an account</Button>
            <Button component={Link} href="/account/forgot-password">Forgot password?</Button>
            <Button component={Link} href="/account/resend-verification">Resend verification email</Button>
          </>}
          {mode === 'reset-password' && invalidLink && <Button component={Link} href="/account/forgot-password">Request a new reset link</Button>}
        </Stack>}
      </Stack>
    </Card>
  </Box></>;
}
