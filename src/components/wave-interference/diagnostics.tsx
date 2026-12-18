'use client';

import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Benchmark } from '@/components/rendering/benchmark';
import { planeResolutions, benchmarkPlaneResolutions } from '@/lib/plane-resolution';
import { oscillator } from '@/lib/dsp-for-artists/course';
import { WaveInterferenceRenderer, type WaveFrontMode } from '@/lib/wave-interference/renderer';
import { waveDefaults, type WaveState } from '@/lib/wave-interference/state';

type Mode = 'continuous' | 'abrupt' | 'ramp';
const state: WaveState = {
  ...waveDefaults, visualization: 'plane', geometry: 'rings', arrangement: 'line',
  layers: 1, smoothOnset: false, xSpacing: 0, ySpacing: 0, rmsLuminosity: false, exposure: 25, blend: 'screen',
};
const resolutions = [...planeResolutions, ...benchmarkPlaneResolutions];
const rampDuration = 1;

export function WaveDiagnostics() {
  const [mode, setMode] = useState<Mode>('abrupt');
  const [frequency, setFrequency] = useState(440);
  const [sourceCount, setSourceCount] = useState(1);
  const [blend, setBlend] = useState<WaveState['blend']>('screen');
  const [frontMode, setFrontMode] = useState<WaveFrontMode>('baseline');
  const [rampSeconds, setRampSeconds] = useState(rampDuration);
  const [restart, setRestart] = useState(0);
  const [benchmark, setBenchmark] = useState(false);
  const [ready, setReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusRef = useRef<HTMLOutputElement>(null);

  useEffect(()=>{
    let cancelled=false;
    queueMicrotask(()=>{
      if(cancelled)return;
      const query=new URLSearchParams(window.location.search);
      const enabled=query.get('benchmark')==='1';
      setBenchmark(enabled);
      if(enabled&&query.get('load')==='maximum'){
        setMode('continuous');
        setSourceCount(8);
        setFrontMode('precise');
        setFrequency(110);
        setBlend('colorEdge');
      }
      setReady(true);
    });
    return ()=>{cancelled=true};
  },[]);

  useEffect(() => {
    if(!ready)return;
    const canvas = canvasRef.current!;
    const renderer = new WaveInterferenceRenderer(canvas, {...state, blend, layers: sourceCount, arrangement: sourceCount>2?'circle':'line', circleRadius:160, xSpacing: sourceCount===2?160:0, smoothOnset: mode === 'ramp'}, frontMode, rampSeconds);
    const source = {
      ...oscillator('diagnostic-1', frequency),
      sourceVoiceKey: 'diagnostic:1', sourceConfidence: 1,
      sourceAmplitude: .18,
    };
    const second = {...source, ...oscillator('diagnostic-2', Math.min(6000,frequency*3.25)), sourceVoiceKey:'diagnostic:2', sourceAmplitude:.18};
    const frequencies = [1, 1.5, 2, 3, 4, 6, 8, 12];
    const many = frequencies.slice(0,sourceCount).map((ratio,index)=>({
      ...source, ...oscillator(`diagnostic-${index+1}`,Math.min(6000,frequency*ratio)),
      sourceVoiceKey:`diagnostic:${index+1}`,
    }));
    renderer.setEnvironmentalSources(sourceCount>2?many:sourceCount===2?[source,second]:[source], sourceCount);
    // Prefill every propagation path, including the displaced eight-source circle.
    if (mode === 'continuous') renderer.primeConstantHistory(sourceCount>2?25:15);
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, devicePixelRatio || 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    let animation = 0, start: number | undefined, lastStatus = -Infinity;
    const snapshot = new URLSearchParams(window.location.search).get('snapshot')==='1';
    const draw = (now: number) => {
      start ??= now;
      renderer.render(now,snapshot);
      if (now - lastStatus >= 250 && statusRef.current) {
        statusRef.current.textContent = [
          canvas.dataset.planeBackend ?? 'Starting',
          canvas.dataset.planeGeometryBackend,
          canvas.dataset.internalRaster,
          canvas.dataset.waveFrontMode,
          `${((now - start) / 1000).toFixed(1)} s since restart`,
        ].filter(Boolean).join(' · ');
        lastStatus = now;
      }
      if(!snapshot)animation = requestAnimationFrame(draw);
    };
    animation = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animation);
      observer.disconnect();
      renderer.destroy();
    };
  }, [ready, mode, frequency, frontMode, rampSeconds, restart, blend, sourceCount]);

  function selectResolution(resolution: number) {
    const url = new URL(window.location.href);
    url.searchParams.set('renderer', 'webgl');
    url.searchParams.set('geometry', 'shader');
    url.searchParams.set('resolution', String(resolution));
    url.searchParams.set('frames', '60');
    if (resolution>2160) {url.searchParams.set('benchmark','1');setBenchmark(true);}
    window.history.replaceState(window.history.state, '', url);
    setRestart(value => value + 1);
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ px: 2, py: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography variant="h6">Synthetic wave diagnostics</Typography>
        <Typography variant="body2">Fixed-frequency sources. No audio capture, audio output, or live signal input.</Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
          <label>Test{' '}
            <select value={mode} onChange={event => setMode(event.target.value as Mode)}>
              <option value="continuous">A — Continuous wave (prefilled)</option>
              <option value="abrupt">B — Abrupt onset</option>
              <option value="ramp">C — Gradual amplitude ramp</option>
            </select>
          </label>
          <label>Blend{' '}
            <select value={blend} onChange={event => setBlend(event.target.value as WaveState['blend'])}>
              <option value="screen">Screen</option>
              <option value="multiply">Multiply</option>
              <option value="edge">B&amp;W Edge</option>
              <option value="colorEdge">Color Domains</option>
            </select>
          </label>
          <label>Sources{' '}
            <select value={sourceCount} onChange={event => setSourceCount(Number(event.target.value))}>
              <option value={1}>1</option>
              <option value={2}>2 (overlapping)</option>
              <option value={8}>8 (maximum)</option>
            </select>
          </label>
          <label>Frequency{' '}
            <select value={frequency} onChange={event => setFrequency(Number(event.target.value))}>
              {[110, 440, 1500, 4000].map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
            </select>
          </label>
          <label>Wavefront lookup{' '}
            <select value={frontMode} onChange={event => setFrontMode(event.target.value as WaveFrontMode)}>
              <option value="baseline">Original</option>
              <option value="phase">Phase continuity only</option>
              <option value="precise">Phase + subpixel front</option>
            </select>
          </label>
          {mode === 'ramp' && <label>Ramp duration{' '}
            <select value={rampSeconds} onChange={event => setRampSeconds(Number(event.target.value))}>
              {[.05, .1, .25, .5, 1].map(seconds => <option key={seconds} value={seconds}>{seconds * 1000} ms</option>)}
            </select>
          </label>}
          <Button size="small" disabled={!ready} onClick={()=>{setMode('continuous');setSourceCount(8);setFrontMode('precise');setFrequency(110);setBlend('colorEdge');setRestart(value=>value+1)}}>Maximum load</Button>
          <Button variant="contained" onClick={() => setRestart(value => value + 1)}>Restart wave</Button>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: .5 }}>
          <Typography variant="body2">GPU raster:</Typography>
          {resolutions.map(size => <Button key={size} size="small" onClick={() => selectResolution(size)}>{size}px</Button>)}
        </Box>
        <Typography variant="body2" component="div">
          <output ref={statusRef} data-testid="diagnostic-status" aria-live="off">Starting renderer</output>
        </Typography>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, position: 'relative', bgcolor: '#050919' }}>
        <canvas key={`${mode}:${frequency}:${frontMode}:${rampSeconds}:${restart}:${blend}:${sourceCount}`} ref={canvasRef} aria-label="Synthetic wave visualization"
          style={{ display: 'block', width: '100%', height: '100%' }} />
        {benchmark&&<Benchmark canvasRef={canvasRef}/>}
      </Box>
    </Box>
  );
}
