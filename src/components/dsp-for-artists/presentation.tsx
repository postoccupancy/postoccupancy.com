'use client';
import { pressureCalibrationKey, readPressureCalibration } from '@/lib/dsp-for-artists/pressure-calibration';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { baseParameters, validateParameters, type DspParameters } from '@/lib/dsp-for-artists/course';
import type { DspAnalysisFrame } from '@/lib/dsp-for-artists/engine';
import { DspCanvas } from './canvas';

const calibrationEvent = 'dsp-pressure-calibration-change';

function subscribeCalibration(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === pressureCalibrationKey || event.key === null) notify();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(calibrationEvent, notify);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(calibrationEvent, notify);
  };
}

const serverCalibration = () => null;

export function DspPresentation() {
  const params = useSearchParams();
  const [parameters, setParameters] = useState<DspParameters>(baseParameters);
  const [connected, setConnected] = useState(false);
  const calibration = useSyncExternalStore(subscribeCalibration, readPressureCalibration, serverCalibration);
  const [calibrating, setCalibrating] = useState(false);
  const [length, setLength] = useState('');
  const lineRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<DspAnalysisFrame | null>(null);
  const liveParametersRef=useRef<DspParameters|null>(null);

  useEffect(() => {
    const session = params.get('session');
    if (!session) return;
    const channel = new BroadcastChannel(`dsp-for-artists:${session}`);
    channel.onmessage = event => {
      if (event.data?.type === 'state') {
        const next={...baseParameters,...validateParameters(event.data.parameters)};
        liveParametersRef.current=next;setParameters(next);
        setConnected(true);
      } else if(event.data?.type==='live-state'){
        liveParametersRef.current={...baseParameters,...validateParameters(event.data.parameters)};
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
    <DspCanvas presentation external={{parameters,frameRef,liveParametersRef}} pressureCalibration={calibration}/>
    {!connected&&<Typography sx={{position:'absolute',inset:0,display:'grid',placeItems:'center',color:'white'}}>Waiting for the tutorial window…</Typography>}
    {showCalibration&&<Box sx={{position:'absolute',right:16,bottom:16,bgcolor:'background.paper',p:1.5,borderRadius:1}}>
      {calibrating ? <Box component="form" onSubmit={event=>{
        event.preventDefault();
        const pixels = lineRef.current?.getBoundingClientRect().width ?? 0;
        if (!Number.isFinite(measuredMeters) || measuredMeters <= 0 || pixels <= 0) return;
        const value = pixels / measuredMeters;
        if (!Number.isFinite(value) || value <= 0) return;
        localStorage.setItem(pressureCalibrationKey, String(value));
        window.dispatchEvent(new Event(calibrationEvent));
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
