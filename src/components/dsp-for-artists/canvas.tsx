'use client';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import Box from '@mui/material/Box';
import { Benchmark } from '../rendering/benchmark';
import { useDspCourse } from './provider';
import type { DspParameters } from '@/lib/dsp-for-artists/course';
import type { DspAnalysisFrame } from '@/lib/dsp-for-artists/engine';
import { colorAt, WorkshopRenderer } from '@/lib/dsp-for-artists/renderer';

export { colorAt };

export function DspCanvas({external,presentation=false,pressureCalibration=null}:{presentation?:boolean;pressureCalibration?:number|null;external?:{parameters:DspParameters;frameRef:MutableRefObject<DspAnalysisFrame|null>;liveParametersRef?:MutableRefObject<DspParameters|null>}}) {
  const [benchmark,setBenchmark]=useState(false);
  useEffect(()=>{let active=true;queueMicrotask(()=>{if(active)setBenchmark(new URLSearchParams(location.search).get('benchmark')==='1')});return()=>{active=false}},[]);
  const course=useDspCourse(),parameters=external?.parameters??course.parameters;
  const externalFrameRef=external?.frameRef,liveParametersRef=external?.liveParametersRef,passive=external!==undefined;
  const canvasRef=useRef<HTMLCanvasElement>(null),rendererRef=useRef<WorkshopRenderer|null>(null),parametersRef=useRef(parameters);

  useEffect(()=>{if(passive){const next=liveParametersRef?.current??parameters;parametersRef.current=next;rendererRef.current?.setParameters(next);return;}return course.subscribeParameters(next=>{parametersRef.current=next;rendererRef.current?.setParameters(next)});},[parameters,passive,liveParametersRef,course.subscribeParameters]);
  useEffect(()=>{
    const canvas=canvasRef.current!;const renderer=new WorkshopRenderer(canvas,parametersRef.current,presentation);rendererRef.current=renderer;
    const unsubscribe=passive?()=>{}:course.engine.subscribe(frame=>renderer.pushFrame(frame));
    const measure=()=>{const box=canvas.getBoundingClientRect();renderer.resize(box.width,box.height,devicePixelRatio||1)};measure();
    const observer=new ResizeObserver(entries=>{const box=entries[0]?.contentRect;if(box)renderer.resize(box.width,box.height,devicePixelRatio||1)});observer.observe(canvas);
    let animation=0,lastExternalSequence=-1,remeasure=true,lastLiveParameters:DspParameters|null=null;const draw=(now:number)=>{if(remeasure){remeasure=false;measure()}const next=liveParametersRef?.current;if(next&&next!==lastLiveParameters){lastLiveParameters=next;renderer.setParameters(next)}const frame=externalFrameRef?.current;if(frame&&frame.sequence!==lastExternalSequence){lastExternalSequence=frame.sequence;renderer.pushFrame(frame)}renderer.render(now);animation=requestAnimationFrame(draw)};animation=requestAnimationFrame(draw);
    return()=>{cancelAnimationFrame(animation);observer.disconnect();unsubscribe();renderer.destroy();rendererRef.current=null};
  },[course.engine,externalFrameRef,liveParametersRef,passive,presentation]);

  useEffect(()=>{rendererRef.current?.setPressureCalibration(pressureCalibration)},[pressureCalibration,course.engine,externalFrameRef,passive]);

  const label=parameters.mode==='timeFrequency'?(parameters.analysis==='fft'?'spectrogram':'scalogram'):parameters.mode==='stripes'?'spectrum':parameters.mode;
  return <Box sx={{position:'relative',width:'100%',height:'100%',minHeight:320,bgcolor:'#050919'}}><canvas ref={canvasRef} aria-label={`${label} audio visualization`} style={{display:'block',width:'100%',height:'100%'}}/>{benchmark&&<Benchmark canvasRef={canvasRef}/>}</Box>;
}
