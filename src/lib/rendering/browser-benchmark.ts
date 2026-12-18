/** A same-tab, local-only benchmark plan. No live audio input or router connection. */
export const benchmarkSuitePath='/lab/gpu-benchmark';
const storageKey='postoccupancy:gpu-suite:v1';
export const suiteInstruments=['Wave Interference','DSP for Artists'] as const;
export type SuiteInstrument=typeof suiteInstruments[number];
export type SuiteCase={id:string;instrument:SuiteInstrument;kind:'auto'|'fixed'|'confirm';resolution:number;secondsRequested:number};
export type SuiteResult=Record<string,unknown>&{passed:boolean;valid?:boolean;reason?:string};
export type SuiteState={version:1;startedAt:string;status:'running'|'complete'|'stopped';profile:'device'|'extended';device:Record<string,unknown>;pending:SuiteCase[];results:(SuiteCase&SuiteResult)[]};
export function createSuite(profile:SuiteState['profile'],device:Record<string,unknown>):SuiteState{
 const sizes=profile==='extended'?[360,540,720,1080,1440,2160,2880,3840,4320]:[360,540,720,1080,1440,2160];
 return {version:1,startedAt:new Date().toISOString(),status:'running',profile,device,results:[],pending:suiteInstruments.flatMap((instrument,index)=>[
  {id:index+'-auto',instrument,kind:'auto' as const,resolution:0,secondsRequested:60},
  ...sizes.map(resolution=>({id:index+'-'+resolution,instrument,kind:'fixed' as const,resolution,secondsRequested:12}))
 ])};
}
export function suiteCaseUrl(step:SuiteCase){
 const path=step.instrument==='Wave Interference'?'/instruments/wave-interference/diagnostics':'/lab/dsp-for-artists/interference-patterns';
 return path+'?'+new URLSearchParams({gpuSuite:'1',suiteCase:step.id,benchmark:'1',load:'maximum',renderer:'webgl',geometry:'shader',frames:'60',resolution:String(step.resolution),benchmarkSeconds:String(step.secondsRequested),propagation:'historical'});
}
export function suiteResult(step:SuiteCase,report:Record<string,unknown>):SuiteResult {
 const expected=step.instrument==='Wave Interference'?8:9;
 const changes=Array.isArray(report.backendChanges)?report.backendChanges:[];
 const passed=report.valid===true&&report.backend==='webgl'&&report.domains==='webgl-three-pass'&&String(report.layers)===String(expected)&&
  (step.resolution===0?report.resolutionMode==='auto':report.raster===step.resolution+'x'+step.resolution)&&
  !changes.some(change=>change.backend!=='webgl')&&Number(report.fps)>=59&&Number(report.p99)<=20&&Number(report.over50)===0;
 return {...report,passed};
}
export function advanceSuite(state:SuiteState,result:SuiteResult):SuiteState{
 const [step,...rest]=state.pending;
 if(state.status!=='running'||!step)return state;
 const results=[...state.results,{...result,...step}];
 let pending=rest;
 if(step.kind==='fixed'&&(!result.passed||rest[0]?.instrument!==step.instrument)){
  pending=rest.filter(item=>item.instrument!==step.instrument||item.kind!=='fixed');
  const best=results.filter(item=>item.instrument===step.instrument&&item.kind==='fixed'&&item.passed).at(-1);
  if(best)pending=[{...step,id:step.instrument==='Wave Interference'?'0-confirm':'1-confirm',kind:'confirm',resolution:best.resolution,secondsRequested:60},...pending];
 }
 return {...state,results,pending,status:pending.length?'running':'complete'};
}
export function readSuite():SuiteState|null{
 try{const value=JSON.parse(sessionStorage.getItem(storageKey)||'null');return value?.version===1&&Array.isArray(value.pending)&&Array.isArray(value.results)?value:null;}catch{return null;}
}
export function saveSuite(state:SuiteState){sessionStorage.setItem(storageKey,JSON.stringify(state));}
export function activeSuiteCase():SuiteCase|null{
 const query=new URLSearchParams(location.search);
 if(query.get('gpuSuite')!=='1')return null;
 const state=readSuite(),step=state?.pending[0];
 return state?.status==='running'&&step&&step.id===query.get('suiteCase')?step:null;
}
export function navigateSuite(state:SuiteState){
 saveSuite(state);
 location.replace(state.status==='running'&&state.pending[0]?suiteCaseUrl(state.pending[0]):benchmarkSuitePath);
}
export function finishSuiteCase(report:Record<string,unknown>,stop=false){
 const state=readSuite(),step=activeSuiteCase();
 if(!state||!step)return;
 const next=advanceSuite(state,suiteResult(step,report));
 navigateSuite(stop?{...next,status:'stopped'}:next);
}
export function stopSuite(){
 const state=readSuite();
 if(state)navigateSuite({...state,status:'stopped'});
 else location.replace(benchmarkSuitePath);
}
export function suiteDevice(){
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2');
 const info=gl?.getExtension('WEBGL_debug_renderer_info');
 const gpu=gl?{renderer:gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),vendor:gl.getParameter(info?.UNMASKED_VENDOR_WEBGL??gl.VENDOR),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE)}:null;
 gl?.getExtension('WEBGL_lose_context')?.loseContext();
 return {userAgent:navigator.userAgent,dpr:devicePixelRatio,screen:{width:screen.width,height:screen.height},viewport:{width:innerWidth,height:innerHeight},gpu,audio:'modeled preview (no microphone or audio output)'};
}
