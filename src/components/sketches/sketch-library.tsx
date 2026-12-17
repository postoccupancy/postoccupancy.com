'use client';
import { PageHeader } from '@/layouts/docs/header';
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { openSavedSketch, sketchRequest, type SavedSketch } from './sketch-controls';
export function SketchLibrary() {
  const [rows, setRows] = useState<SavedSketch[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<SavedSketch | null>(null);
  const [deleting, setDeleting] = useState<SavedSketch | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; void sketchRequest('').then(data => { if (active) setRows(data); }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  async function change() {
    setBusy(true); setError('');
    try {
      if (editing) { const row = await sketchRequest('/' + editing.id, 'PATCH', { name }); setRows(current => current.map(item => item.id === row.id ? row : item)); setEditing(null); }
      if (deleting) { await sketchRequest('/' + deleting.id, 'DELETE'); setRows(current => current.filter(item => item.id !== deleting.id)); setDeleting(null); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <><PageHeader title="My Sketches" section="Account"/><Box sx={{ maxWidth: 900, mx: 'auto', p: 3 }}><Stack spacing={2}>
    
    {error && <Alert severity="error">{error}</Alert>}
    {loading ? <Typography>Loading sketches…</Typography> : !rows.length && <Typography>No saved sketches yet. Save one from either instrument.</Typography>}
    {rows.map(row => <Card key={row.id} variant="outlined" sx={{ p: 2 }}><Stack spacing={1}><Typography variant="h6">{row.name}</Typography><Typography variant="caption">{row.document.instrument === 'dsp-for-artists' ? 'DSP for Artists' : 'Wave Interference'}</Typography><Typography>{row.description}</Typography><Stack direction="row" spacing={1}><Button onClick={() => { try { openSavedSketch(row); } catch { setError('Unable to open sketch.'); } }}>Open</Button><Button onClick={() => { setName(row.name); setEditing(row); }}>Rename</Button><Button color="error" onClick={() => setDeleting(row)}>Delete</Button></Stack></Stack></Card>)}
    <Dialog open={Boolean(editing || deleting)} onClose={() => { if (!busy) { setEditing(null); setDeleting(null); } }}><DialogTitle>{editing ? 'Rename sketch' : 'Delete sketch?'}</DialogTitle><DialogContent>{error && <Alert severity="error">{error}</Alert>}{editing ? <TextField autoFocus label="Name" value={name} onChange={e => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} sx={{ mt: 1 }} /> : <Typography>Delete {deleting?.name}? This cannot be undone.</Typography>}</DialogContent><DialogActions><Button disabled={busy} onClick={() => { setEditing(null); setDeleting(null); }}>Cancel</Button><Button disabled={busy || Boolean(editing && !name.trim())} color={deleting ? 'error' : 'primary'} onClick={() => void change()}>{editing ? 'Rename' : 'Delete'}</Button></DialogActions></Dialog>
  </Stack></Box></>;
}
