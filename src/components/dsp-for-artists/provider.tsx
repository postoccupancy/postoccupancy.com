'use client';
import { takeOpenedSketch, type SavedSketch } from '@/lib/sketches/open';
import { copySketchLink } from '@/lib/sketches/codec';

import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,startTransition,type ReactNode} from 'react';
import {baseParameters,decodeSketch,encodeSketch,lessonBySlug,lessonSlugs,oscillator,validateParameters,migrateLegacyMicrophone,MAX_OSCILLATOR_SLOTS,type DspOscillator,type DspParameters,type LessonSlug} from '@/lib/dsp-for-artists/course';
import {DspEngine,type DspEngineContract,type DspEngineStatus} from '@/lib/dsp-for-artists/engine';
import {ElectricSeaSource,defaultElectricSeaSettings,type ElectricSeaSettings,type ElectricSeaSnapshot} from '@/lib/dsp-for-artists/electric-sea-source';
import {useSignalRouterClient} from '@/components/signals/router-provider';

export type DspInputMode='manual'|'electric-sea';
interface ContextValue{applySketch:(row:SavedSketch)=>boolean;openedSketch:SavedSketch|null;manualParameters:DspParameters;parameters:DspParameters;inputMode:DspInputMode;electricSettings:ElectricSeaSettings;electricSource:ElectricSeaSource;getLiveParameters:()=>DspParameters;subscribeParameters:(listener:(parameters:DspParameters)=>void)=>()=>void;ready:boolean;engine:DspEngineContract;audioStatus:DspEngineStatus;setInputMode:(mode:DspInputMode)=>void;setElectricSettings:(values:Partial<ElectricSeaSettings>)=>void;setParameter:<K extends keyof DspParameters>(key:K,value:DspParameters[K])=>void;setOscillator:(id:string,values:Partial<DspOscillator>)=>void;setOscillatorCount:(count:number)=>void;connectSlotMicrophone:()=>void;slotMicrophoneConnected:boolean;slotMicrophonePending:boolean;slotMicrophoneError:string|null;setMonitorMuted:(muted:boolean)=>Promise<void>;enterLesson:(slug:LessonSlug)=>void;applyParameters:(values:Partial<DspParameters>)=>void;resetLesson:(slug:LessonSlug)=>void;resetAllLessons:()=>void;copyLink:()=>Promise<void>;openPresentation:()=>void;channelRef:React.MutableRefObject<BroadcastChannel|null>}
const Context=createContext<ContextValue|null>(null),STORAGE='dsp-for-artists:v6:lessons',LEGACY_STORAGE_KEYS=['dsp-for-artists:v5:lessons','dsp-for-artists:v4:lessons','dsp-for-artists:v3:lessons'];
const defaultsFor=(slug:LessonSlug):DspParameters=>({...baseParameters,...lessonBySlug(slug)!.defaults});
type LessonStates=Partial<Record<LessonSlug,DspParameters>>;
function readStates():LessonStates{try{const current=sessionStorage.getItem(STORAGE),legacyValue=LEGACY_STORAGE_KEYS.map(key=>sessionStorage.getItem(key)).find(Boolean),legacy=!current,stored=JSON.parse(current??legacyValue??'{}') as Record<string,unknown>,result:LessonStates={};for(const slug of lessonSlugs){if(stored[slug]){const candidate=stored[slug] as Record<string,unknown>,migrated=validateParameters(candidate);if(legacy&&candidate.mode==='pressure'){migrated.pressureComposition=candidate.layerSource==='separate'?(migrated.pressureComposition??'separated'):'combined';migrated.layerSource='separate';}result[slug]=migrateLegacyMicrophone({...defaultsFor(slug),...migrated,...(legacy?{harmonicMarkers:false}:{})});}}return result}catch{return{}}}

export function DspCourseProvider({children}:{children:ReactNode}){
 const router=useSignalRouterClient(),[source]=useState(()=>new ElectricSeaSource(router));
 const[manualParameters,setParameters]=useState(baseParameters),[inputMode,setInputMode]=useState<DspInputMode>('manual'),[electricSettings,setElectricSettingsState]=useState(defaultElectricSeaSettings),[ready,setReady]=useState(false),[engine]=useState(()=>new DspEngine(baseParameters)),[audioStatus,setAudioStatus]=useState<DspEngineStatus>(()=>engine.getStatus());
 const [openedSketch,setOpenedSketch]=useState<SavedSketch|null>(null);
 const slots=manualParameters.oscillators;
 const micSlots=useMemo(()=>new Set(slots.flatMap((slot,index)=>slot.source==='mic'?[index]:[])),[slots]);
 const parameters=manualParameters;
 const getLiveParameters=useCallback(()=>inputMode==='manual'?manualParameters:mergeLiveOscillators(manualParameters,source.getSnapshot()),[manualParameters,inputMode,source]);
 const subscribeParameters=useCallback((listener:(parameters:DspParameters)=>void)=>{
   const update=()=>listener(getLiveParameters());update();
   return inputMode==='electric-sea'?source.subscribe(update):()=>{};
 },[getLiveParameters,inputMode,source]);
 const latestParameters=useRef(parameters);
 const benchmarkFixture=useRef(false);
 const initialized=useRef(false),activeLesson=useRef<LessonSlug|null>(null),states=useRef<LessonStates>({}),shared=useRef<Partial<DspParameters>>({}),channelRef=useRef<BroadcastChannel|null>(null),session=useRef('');
 useEffect(()=>{let cancelled=false;queueMicrotask(()=>{if(cancelled||initialized.current)return;initialized.current=true;const query=new URLSearchParams(location.search);benchmarkFixture.current=query.get('benchmark')==='1'&&query.get('load')==='maximum';if(benchmarkFixture.current){shared.current={...baseParameters,mode:'pressure',pressureComposition:'domains',pressureLayerColor:'emission-frequency',pressurePropagation:query.get('propagation')==='current'?'current':'historical',waveGeometry:'radial',layerLayout:'circle',layerRotation:'even',oscillators:Array.from({length:MAX_OSCILLATOR_SLOTS},(_,index)=>oscillator(`benchmark-${index+1}`,[110,165,220,330,440,660,880,1320,1760][index]))};setReady(true);return;}states.current=readStates();const opened=takeOpenedSketch('dsp-for-artists');setOpenedSketch(opened);if(opened?.document.instrument==='dsp-for-artists'&&opened.document.input){setInputMode(opened.document.input.inputMode);setElectricSettingsState(opened.document.input.electricSettings)}shared.current=opened?.document.instrument==='dsp-for-artists'?opened.document.parameters:decodeSketch(new URLSearchParams(location.search).get('sketch'));setReady(true)});return()=>{cancelled=true}},[]);
 useEffect(()=>{if(inputMode==='electric-sea')return source.start()},[inputMode,source]);
 useEffect(()=>source.configure({...electricSettings,maximumVoices:slots.length},micSlots),[electricSettings,slots.length,micSlots,source]);
 useEffect(()=>{
   if(!ready)return;
   const publish=(live:boolean)=>{const next=getLiveParameters();latestParameters.current=next;engine.configure(next);channelRef.current?.postMessage({type:live?'live-state':'state',parameters:next});};
   publish(false);
   return inputMode==='electric-sea'?source.subscribe(()=>publish(true)):undefined;
 },[engine,getLiveParameters,inputMode,ready,source]);
 useEffect(()=>{if(!ready)return;const slug=activeLesson.current;if(slug){states.current[slug]=manualParameters;if(!benchmarkFixture.current)sessionStorage.setItem(STORAGE,JSON.stringify(states.current))}},[manualParameters,ready]);
 useEffect(()=>engine.subscribe(frame=>channelRef.current?.postMessage({type:'analysis',frame})),[engine]);useEffect(()=>engine.subscribeStatus(next=>setAudioStatus(current=>current.state===next.state&&current.source===next.source&&current.message===next.message?current:next)),[engine]);
 useEffect(()=>{if(!ready)return;engine.startPreview();if(benchmarkFixture.current&&new URLSearchParams(location.search).get('gpuSuite')==='1')return;const resume=()=>{void engine.start().catch(()=>{});window.removeEventListener('click',resume);window.removeEventListener('keydown',resume)};window.addEventListener('click',resume);window.addEventListener('keydown',resume);return()=>{window.removeEventListener('click',resume);window.removeEventListener('keydown',resume)}},[engine,ready]);
 const disposalTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{
   if(disposalTimer.current!==null){
     clearTimeout(disposalTimer.current);
     disposalTimer.current=null;
   }
   return ()=>{
     // Strict Mode immediately re-runs setup with the same engine in development.
     disposalTimer.current=setTimeout(()=>{
       channelRef.current?.close();
       void engine.destroy();
     },0);
   };
 },[engine]);
 const setParameter=useCallback(<K extends keyof DspParameters>(key:K,value:DspParameters[K])=>setParameters(current=>({...current,[key]:value})),[setParameters]);
 const setElectricSettings=useCallback((values:Partial<ElectricSeaSettings>)=>setElectricSettingsState(current=>({...current,...values})),[setElectricSettingsState]);
 const setOscillator=useCallback((id:string,values:Partial<DspOscillator>)=>setParameters(current=>({...current,oscillators:current.oscillators.map(item=>item.id===id?{...item,...values}:item)})),[setParameters]);
 const setOscillatorCount=useCallback((requested:number)=>setParameters(current=>{const count=Math.max(0,Math.min(MAX_OSCILLATOR_SLOTS,Math.round(requested)));if(count===current.oscillators.length)return current;if(count<current.oscillators.length)return{...current,oscillators:current.oscillators.slice(0,count)};const additions:Array<DspOscillator>=[];for(let index=current.oscillators.length;index<count;index++){let number=index+1;while(current.oscillators.some(item=>item.id===`oscillator-${number}`)||additions.some(item=>item.id===`oscillator-${number}`))number++;additions.push(oscillator(`oscillator-${number}`,110*Math.pow(1.5,index)));}return{...current,oscillators:[...current.oscillators,...additions]}}),[setParameters]);
 const [slotMicrophonePending,setSlotMicrophonePending]=useState(false);
 const [slotMicrophoneError,setSlotMicrophoneError]=useState<string|null>(null);
 const connectSlotMicrophone=useCallback(()=>{
   setSlotMicrophoneError(null);
   setSlotMicrophonePending(true);
   void engine.connectSlotMicrophone().catch((error:unknown)=>{
     const name=error instanceof Error?error.name:'';
     const message=name==='NotAllowedError'?'Microphone access was blocked. Allow it in your browser’s site settings, then try again.'
       :name==='NotFoundError'?'No microphone was found. Connect one, then try again.'
       :name==='NotReadableError'?'The microphone could not be opened. Check the device and close apps using it, then try again.'
       :error instanceof Error?error.message:'Could not connect to the microphone.';
     setSlotMicrophoneError(message);
   }).finally(()=>setSlotMicrophonePending(false));
 },[engine]);
 const slotMicrophoneConnected=engine.hasSlotMicrophone();
 const setMonitorMuted=useCallback(async(muted:boolean)=>{setParameters(current=>({...current,monitorMuted:muted}));await engine.start().catch(()=>{})},[engine,setParameters]);
 const applySketch=useCallback((row:SavedSketch)=>{const doc=row.document;if(doc.instrument!=='dsp-for-artists'||doc.lesson!==activeLesson.current)return false;states.current[doc.lesson]=doc.parameters;setParameters(doc.parameters);setOpenedSketch(row);if(doc.input){setInputMode(doc.input.inputMode);setElectricSettingsState(doc.input.electricSettings)}return true},[setParameters,setOpenedSketch,setInputMode,setElectricSettingsState]);
 const applyParameters=useCallback((values:Partial<DspParameters>)=>setParameters(current=>({...current,...values})),[setParameters]);
 const enterLesson=useCallback((slug:LessonSlug)=>{if(activeLesson.current===slug)return;const previous=activeLesson.current;if(previous)states.current[previous]=manualParameters;let next=states.current[slug]??defaultsFor(slug);if(Object.keys(shared.current).length){next=migrateLegacyMicrophone({...next,...shared.current});shared.current={};}states.current[slug]=next;activeLesson.current=slug;if(!benchmarkFixture.current)sessionStorage.setItem(STORAGE,JSON.stringify(states.current));setParameters(next)},[manualParameters,setParameters]);
 const resetLesson=useCallback((slug:LessonSlug)=>{const next=defaultsFor(slug);states.current[slug]=next;if(!benchmarkFixture.current)sessionStorage.setItem(STORAGE,JSON.stringify(states.current));if(activeLesson.current===slug)setParameters(next)},[setParameters]);
 const resetAllLessons=useCallback(()=>{const nextStates=Object.fromEntries(lessonSlugs.map(slug=>[slug,defaultsFor(slug)])) as Record<LessonSlug,DspParameters>;states.current=nextStates;if(!benchmarkFixture.current)sessionStorage.setItem(STORAGE,JSON.stringify(nextStates));const slug=activeLesson.current;if(slug)setParameters(nextStates[slug])},[setParameters]);
 const copyLink=useCallback(async()=>{await copySketchLink(encodeSketch(manualParameters))},[manualParameters]);
 const openPresentation=useCallback(()=>{channelRef.current?.close();session.current=crypto.randomUUID();channelRef.current=new BroadcastChannel(`dsp-for-artists:${session.current}`);channelRef.current.onmessage=event=>{if(event.data?.type==='ready')channelRef.current?.postMessage({type:'state',parameters:latestParameters.current})};window.open(`/lab/dsp-for-artists/presentation?session=${session.current}`,'_blank','noopener');channelRef.current.postMessage({type:'state',parameters:latestParameters.current})},[]);
 const value=useMemo(()=>({applySketch,openedSketch,manualParameters,parameters,inputMode,electricSettings,electricSource:source,getLiveParameters,subscribeParameters,ready,engine,audioStatus,setInputMode,setElectricSettings,setParameter,setOscillator,setOscillatorCount,connectSlotMicrophone,slotMicrophoneConnected,slotMicrophonePending,slotMicrophoneError,setMonitorMuted,enterLesson,applyParameters,resetLesson,resetAllLessons,copyLink,openPresentation,channelRef}),[applySketch,openedSketch,manualParameters,parameters,inputMode,electricSettings,source,getLiveParameters,subscribeParameters,ready,engine,audioStatus,setInputMode,setElectricSettings,setParameter,setOscillator,setOscillatorCount,connectSlotMicrophone,slotMicrophoneConnected,slotMicrophonePending,slotMicrophoneError,setMonitorMuted,enterLesson,applyParameters,resetLesson,resetAllLessons,copyLink,openPresentation]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useDspCourse(){const value=useContext(Context);if(!value)throw new Error('DSP course provider missing');return value}

/** Merge live slots without mutating persisted manual settings. */
export function mergeLiveOscillator(slot:DspOscillator,voice:DspOscillator|undefined):DspOscillator {
 if(slot.source==='mic')return slot;
 return voice?{...slot,playing:true,waveform:voice.waveform,frequency:voice.frequency,phase:voice.phase,levelDb:voice.levelDb,sourceVoiceKey:voice.sourceVoiceKey,sourceConfidence:voice.sourceConfidence}:{...slot,playing:false,sourceVoiceKey:undefined};
}
function mergeLiveOscillators(parameters:DspParameters,snapshot:ElectricSeaSnapshot):DspParameters{
 const voices=new Map(snapshot.oscillators.map(voice=>[voice.id,voice]));
 return {...parameters,oscillators:parameters.oscillators.map((slot,index)=>mergeLiveOscillator(slot,voices.get(`electric-sea-${index+1}`)))};
}
/** UI-only live readouts are local and coalesced; they never drive the engine or canvas. */
export function useDspElectricSea(){
 const {electricSource,inputMode}=useDspCourse();
 const [snapshot,setSnapshot]=useState(electricSource.getSnapshot);
 useEffect(()=>{
   if(inputMode!=='electric-sea')return;
   let timer:ReturnType<typeof setTimeout>|undefined;
   const update=()=>{if(timer!==undefined)return;timer=setTimeout(()=>{timer=undefined;startTransition(()=>setSnapshot(electricSource.getSnapshot()));},200);};
   const unsubscribe=electricSource.subscribe(update);update();
   return()=>{unsubscribe();if(timer!==undefined)clearTimeout(timer);};
 },[electricSource,inputMode]);
 return snapshot;
}
