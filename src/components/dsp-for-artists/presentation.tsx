'use client';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { baseParameters, validateParameters, type DspParameters } from '@/lib/dsp-for-artists/course';
import type { DspAnalysisFrame } from '@/lib/dsp-for-artists/engine';
import { DspCanvas } from './canvas';

const calibrationKey = 'dsp-pressure-presentation-calibration';

export function DspPresentation() {
  const params = useSearchParams();
  const [parameters, setParameters] = useState<DspParameters>(baseParameters);
  const [connected, setConnected] = useState(false);
  const [calibration, setCalibration] = useState<number | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [length, setLength] = useState('');
  const lineRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<DspAnalysisFrame | null>(null);

  useEffect(() => {
    const stored = Number(localStorage.getItem(calibrationKey));
    if (Number.isFinite(stored) && stored > 0) setCalibration(stored);
  }, []);

  useEffect(() => {
    const session = params.get('session');
    if (!session) return;
    const channel = new BroadcastChannel(`dsp-for-artists:${session}`);
    channel.onmessage = event => {
      if (event.data?.type === 'state') {
        setParameters(current => ({...current, ...validateParameters(event.data.parameters)}));
        setConnected(true);
      } else if (event.data?.type === 'analysis') {
        frameRef.current = event.data.frame as DspAnalysisFrame;
      }
    };
    channel.postMessage({type:'ready'});
    return () => channel.close();
  }, [params]);

  const showCalibration = connected && parameters.mode === 'pressure' && parameters.pressureScale === 'calibrated';
  const measuredMeters = Number(length);
  return <Box sx={{position:'fixed',inset:0,bgcolor:'#050919'}}>
    <DspCanvas presentation external={{parameters,frameRef}} pressureCalibration={calibration}/>
    {!connected&&<Typography sx={{position:'absolute',inset:0,display:'grid',placeItems:'center',color:'white'}}>Waiting for the tutorial window…</Typography>}
    {showCalibration&&<Box sx={{position:'absolute',right:16,bottom:16,bgcolor:'background.paper',p:1.5,borderRadius:1}}>
      {calibrating ? <Box component="form" onSubmit={event=>{
        event.preventDefault();
        const pixels = lineRef.current?.getBoundingClientRect().width ?? 0;
        if (!Number.isFinite(measuredMeters) || measuredMeters <= 0 || pixels <= 0) return;
        const value = pixels / measuredMeters;
        if (!Number.isFinite(value) || value <= 0) return;
        localStorage.setItem(calibrationKey, String(value));
        setCalibration(value);
        setCalibrating(false);
      }}>
        <Typography>Measure the line end to end on the display or wall.</Typography>
        <Box ref={lineRef} sx={{width:'min(65vw, 600px)',height:3,bgcolor:'text.primary',my:2}}/>
        <TextField size="small" label="Measured length (m)" type="number" value={length} onChange={event=>setLength(event.target.value)} slotProps={{htmlInput:{min:.001,step:'any'}}}/>
        <Button type="submit" disabled={!Number.isFinite(measuredMeters)||measuredMeters<=0}>Save scale</Button>
        <Button onClick={()=>setCalibrating(false)}>Cancel</Button>
      </Box> : <Button size="small" onClick={()=>setCalibrating(true)}>
        {calibration ? 'Recalibrate physical scale' : 'Calibrate physical scale (required for 1:1)'}
      </Button>}
    </Box>}
  </Box>;
}
