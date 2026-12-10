'use client';
import { useEffect, useState } from 'react';
import { authClient } from '@/lib/auth/client';
import { useRouter } from 'next/navigation';
import NextLink from 'next/link';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Menu, MenuItem, Snackbar, Stack, TextField, Typography } from '@mui/material';
import MoreVert from '@mui/icons-material/MoreVert';
import { parseSketchDocument, sketchPath, type SketchDocument } from '@/lib/sketches/document';

import { sketchFingerprint } from '@/lib/sketches/equality';
import type { SavedSketch } from '@/lib/sketches/open';
export type { SavedSketch } from '@/lib/sketches/open';
export async function sketchRequest(path: string, method = 'GET', data?: unknown) {
  const result = await fetch('/api/sketches' + path, { method, cache: 'no-store', ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) });
  if (result.status === 401) throw new Error('Sign in to access your saved sketches.');
  if (!result.ok) throw new Error('Sketch request failed. Please try again.');
  return result.status === 204 ? null : result.json();
}
export function openSavedSketch(row: SavedSketch) {
  // Transfer the full snapshot, not a compact legacy URL diff.
  const document = parseSketchDocument(row.document);
  sessionStorage.setItem('postoccupancy:open-sketch', JSON.stringify({ ...row, document }));
  location.assign(sketchPath(document));
}
export function SketchControls({ capture, copyLink, presentation, label = 'Sketch actions', disabled = false, opened = null, applySketch }: { capture: () => SketchDocument; copyLink: () => Promise<void>; presentation?: { label: string; run: () => void }; label?: string; disabled?: boolean; opened?: SavedSketch | null; applySketch?: (row: SavedSketch) => boolean }) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const canSave = !isPending && session?.user.emailVerified === true;
  const [saved, setSaved] = useState<SavedSketch | null>(null);
  const active = saved ?? opened;
  const current = disabled ? null : capture();
  const dirty = Boolean(active && current && sketchFingerprint(current) !== sketchFingerprint(parseSketchDocument(active.document)));
  useEffect(() => { if (!dirty) return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [mode, setMode] = useState<'save' | 'open' | null>(null);
  const [snapshot, setSnapshot] = useState<SketchDocument | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<SavedSketch[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function begin(next: 'save' | 'open' | 'copy') {
    setAnchor(null); if (!canSave) return; setError(''); setNotice(''); if (next === 'save' && active) { setBusy(true); try { const row = await sketchRequest('/' + active.id, 'PATCH', { document: capture() }); setSaved(row); setNotice('Sketch saved.'); } catch (e) { setNotice((e as Error).message); } finally { setBusy(false); } return; }
    setMode(next === 'copy' ? 'save' : next);
    if (next !== 'open') { try { setSnapshot(capture()); setName(next === 'copy' && active ? active.name + ' copy' : ''); setDescription(active?.description ?? ''); } catch { setSnapshot(null); setError('Unable to capture sketch.'); } return; }
    setRows([]); setBusy(true);
    try { setRows(await sketchRequest('')); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function save() {
    if (!canSave) return;
    setBusy(true); setError('');
    try { const row = await sketchRequest('', 'POST', { name, description, document: snapshot }); setSaved(row); setMode(null); setNotice('Sketch saved.'); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <>
    <Typography variant="body2" noWrap sx={{ maxWidth: { xs: 100, sm: 220 } }} title={active?.name ?? 'Untitled sketch'} aria-label={dirty ? 'Unsaved changes' : 'Sketch name'}>{active?.name ?? 'Untitled sketch'}{dirty ? ' *' : ''}</Typography>
    <IconButton aria-label={label} disabled={disabled || busy} onClick={e => setAnchor(e.currentTarget)}><MoreVert /></IconButton>
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
      <MenuItem onClick={() => { setAnchor(null); setError(''); void copyLink().then(() => setNotice('Sketch link copied.')).catch(() => setNotice('Could not copy sketch link.')); }}>Copy Sketch Link</MenuItem>
      <MenuItem disabled={!canSave} onClick={() => void begin('save')}>Save Sketch</MenuItem>
      <MenuItem disabled={!canSave} onClick={() => void begin('copy')}>Save As</MenuItem>
      <MenuItem disabled={!canSave} onClick={() => void begin('open')}>Open Sketch</MenuItem>
      <MenuItem disabled={!canSave} component={NextLink} href="/account/sketches">My Sketches</MenuItem>
      {presentation && <MenuItem onClick={() => { setAnchor(null); presentation.run(); }}>{presentation.label}</MenuItem>}
    </Menu>
    <Dialog open={mode !== null} onClose={() => !busy && setMode(null)} fullWidth maxWidth="sm">
      <DialogTitle>{mode === 'save' ? 'Save sketch' : 'Open sketch'}</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        {error && <Alert severity="error">{error} {error.startsWith('Sign in') && <Button component={NextLink} href="/account/sign-in">Sign in</Button>}</Alert>}
        {mode === 'save' ? <><TextField autoFocus label="Name" value={name} onChange={e => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} /><TextField label="Description" multiline rows={3} value={description} onChange={e => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} /><Typography variant="caption">Saves a new private copy of the current configuration.</Typography></> : <>
          {busy && <Typography>Loading sketches…</Typography>}
          {!busy && !error && !rows.length && <Typography>No saved sketches yet.</Typography>}
          {rows.map(row => <Button key={row.id} variant="outlined" onClick={() => { try { const document = parseSketchDocument(row.document); const next = { ...row, document }; if (dirty && !window.confirm('Discard unsaved changes?')) return; if (applySketch?.(next)) { setSaved(next); setMode(null); } else { sessionStorage.setItem('postoccupancy:open-sketch', JSON.stringify(next)); if (document.instrument === 'dsp-for-artists' && current?.instrument === 'dsp-for-artists') location.assign(sketchPath(document)); else router.push(sketchPath(document)); setMode(null); } } catch { setError('Unable to open sketch.'); } }}>{row.name}</Button>)}
        </>}
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setMode(null)}>Close</Button>{mode === 'save' && <Button variant="contained" disabled={busy || !canSave || !name.trim() || !snapshot} onClick={() => void save()}>Save</Button>}</DialogActions>
    </Dialog>
    <Snackbar open={Boolean(notice)} message={notice} autoHideDuration={4000} onClose={() => setNotice('')} />
  </>;
}
