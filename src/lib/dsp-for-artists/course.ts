import { validatePlaneResolution } from '../plane-resolution';
import { encodeSketchPayload, decodeSketchPayload } from '@/lib/sketches/codec';
import { pressureFieldWidthRange, pressureMotionPresets, waveformIntervalRange, type PressureMotion } from './pressure-motion';
export const lessonSlugs = ['audio-processing', 'interference-patterns', 'make-some-art'] as const;
export type LessonSlug = (typeof lessonSlugs)[number];
export type DspMode = 'stripes' | 'rings' | 'timeFrequency' | 'pressure' | 'crest'; // rings and crest are accepted only for legacy-state migration
export type BandFilter = 'raw' | 'low' | 'mid' | 'high';

export interface DspOscillator { id:string;playing:boolean;waveform:OscillatorType;frequency:number;levelDb:number;cutoff:number;direction:number;phase:number;band:BandFilter;mic?:DspMicSettings;source?:'oscillator'|'mic';sourceVoiceKey?:string;sourceConfidence?:number;sourceAmplitude?:number }
export interface DspMicSettings { gainDb:number; visualInfluence:number; cutoff:number; direction:number }
export const defaultMicSettings: DspMicSettings = {gainDb:0,visualInfluence:1.5,cutoff:12000,direction:0};
export const micSettings = (slot:DspOscillator) => slot.mic ?? defaultMicSettings;
export const activeMicSlots = (parameters:DspParameters) =>
  parameters.oscillators.filter(slot => slot.playing && slot.source === 'mic');
export const MAX_OSCILLATOR_SLOTS = 9;

export interface DspMicrophone { enabled:boolean;gainDb:number;visualInfluence:number;cutoff:number;direction:number;analyzing:boolean;monitoring:boolean }
export interface DspParameters extends PressureMotion {
  smoothOnset: boolean;
  rasterResolution: number;
  waveformInSketch: boolean;
  waveformInPresentation: boolean;
  waveformInterval: number;
  waveformAlignment: string;
 oscillators:DspOscillator[];microphone:DspMicrophone;monitorMuted:boolean;
 analysis:'fft'|'cwt';spectrum:'raw'|'relative';frequencyAxis:'log'|'linear';fftSize:number;spectrumDisplayBands:number;spectrumSource:'measured'|'modeled';cwtCycles:number;cwtAverage:number;harmonicMarkers:boolean;fixedDb:boolean;dbFloor:number;dbCeiling:number;
 mode:DspMode;amplitudeBlend:'multiply'|'add'|'maximum'|'blend';excludeQuietSpectrumValues:boolean;rgbBlend:'multiply'|'screen';blendAmount:number;radialExtent:number;radialSourceRadius:number;
 waveGeometry:'linear'|'radial';layerLayout:'line'|'circle';layerSource:'separate'|'combined';pressurePropagation:'current'|'historical';pressureComposition:'separated'|'organic'|'combined'|'domains';pressureDomainPersistence:number;pressureDomainCleanup:boolean;pressureDomainSoftening:number;pressureLayerColor:'source'|'mono'|'emission-frequency';pressureTone:'continuous'|'zero-crossing';layoutRadius:number;layerRotation:'none'|'even'|'fixed';angleStep:number;angleOffset:number;xSpacing:number;ySpacing:number;
 palette:'spectral'|'mineral'|'temperature'|'mono';rmsPulse:'off'|'thickness'|'opacity';rmsPulseDepth:number;rmsLuminosity:boolean;colorPulseDepth:number;pressureChroma:number;
 exposure:number;gate:number;adaptive:boolean;adaptation:number;contrast:number;response:number;persistence:number;diffusion:number;background:number;
}
export const oscillator=(id:string,frequency:number,direction=0):DspOscillator=>({id,playing:true,waveform:'sine',frequency,levelDb:-9,cutoff:4000,direction,phase:0,band:'raw'});
export const baseParameters:DspParameters={
 oscillators:[oscillator('oscillator-1',110,0)],microphone:{enabled:false,gainDb:0,visualInfluence:1.5,cutoff:12000,direction:0,analyzing:true,monitoring:false},monitorMuted:true,
 analysis:'fft',spectrum:'raw',frequencyAxis:'log',fftSize:2048,spectrumDisplayBands:256,spectrumSource:'measured',cwtCycles:6,cwtAverage:120,harmonicMarkers:false,fixedDb:false,dbFloor:-90,dbCeiling:-15,
 mode:'stripes',amplitudeBlend:'multiply',excludeQuietSpectrumValues:false,rgbBlend:'multiply',blendAmount:.5,radialExtent:400,radialSourceRadius:1,waveGeometry:'linear',layerLayout:'line',layerSource:'separate',...pressureMotionPresets.default,smoothOnset:true,rasterResolution:0,waveformInSketch:true,waveformInPresentation:true,waveformInterval:waveformIntervalRange.min,waveformAlignment:'',pressurePropagation:'current',pressureComposition:'separated',pressureDomainPersistence:15,pressureDomainCleanup:true,pressureDomainSoftening:22,pressureLayerColor:'source',pressureTone:'continuous',layoutRadius:400,layerRotation:'none',angleStep:60,angleOffset:0,xSpacing:120,ySpacing:0,
 palette:'spectral',rmsPulse:'off',rmsPulseDepth:2,rmsLuminosity:false,colorPulseDepth:2,pressureChroma:1.5,exposure:25,gate:0,adaptive:false,adaptation:.5,contrast:1,response:0,persistence:0,diffusion:0,background:.08,
};
export interface Lesson {slug:LessonSlug;number:number;title:string;summary:string;defaults:Partial<DspParameters>;exercises:string[]}
export const lessons:Lesson[]=[
 {slug:'audio-processing',number:1,title:'Harmonics',summary:'Goal: see how all sounds are composed of pure sine waves.',defaults:{mode:'stripes',analysis:'fft',oscillators:[{...oscillator('oscillator-1',110),waveform:'sine'}]},
 exercises:[
    'You are now playing a single sine wave in Oscillator 1. Change its frequency and level. Unmute audio to hear the result.',
    'Add a second sine wave. Change its frequency and level. Notice how the resulting waveform changes.',
    'Turn off the second oscillator and change the waveform to sawtooth. Notice the smooth harmonic series -- a sawtooth wave is a synthesized sound computed as the combination of all harmonics from a fundamental tone.',
    'Try adjusting the cutoff filter -- also known as a low-pass filter. This removes higher harmonics from the sound.',
    'Switch the oscillator source to Mic. Sing or whistle or speak -- what kind of waveform does it create? Do you see harmonics?',
    'Notice how this visualization has only one axis. Amplitude is expressed as color intensity. The y-axis is up for grabs. Try changing the visualization to Radial.',
    'Change the visualization to Time. Notice how the x-axis is now time and the y-axis is frequency. The color intensity represents amplitude.',
]},
 {slug:'interference-patterns',number:2,title:'Interference',summary:'Goal: see how waves combine in space.',defaults:{mode:'pressure',analysis:'fft',layerSource:'separate',pressureComposition:'combined',oscillators:[oscillator('oscillator-1',110),{...oscillator('oscillator-2',165),playing:false}]},
 exercises:[
    'Waveforms can also combine differently depending on their relationship in space. Watch this visualization of a sine waveform as seen from above. Darker areas represent higher amplitude.',
    'Play the second sine wave and change its direction between 180 and 0 degrees. Notice how the resulting waveform changes for someone standing in the middle.',
    'Try changing waveform shapes and angles to see how interference patterns vary.',
    'Most sound sources emit pressure waves radially, rather than as parallel lines. Under Layers, change Wave geometry to Radial; use Layer arrangement separately to position the source origins.',
    'Try different methods of representing the interference. Change the blend mode to screen, then compare Combined output with Separate sources.',
]},
 {slug:'make-some-art',number:3,title:'Sandbox',summary:'Goal: Use the complete instrument and save a restorable visual state.',defaults:{mode:'stripes',analysis:'cwt',waveGeometry:'radial',oscillators:[oscillator('oscillator-1',110),oscillator('oscillator-2',165),oscillator('oscillator-3',220)],rmsPulse:'thickness'},exercises:[
    'Open the Expression control panel and try the Exposure control. This increases the intensity of peaks.',
    'Turn on the mic and adjust the Noise gate. This removes signal below a certain amplitude level, such as background noise.',
    'Try smoothness and persistence. These slow the rate of response to the incoming signal. This can be useful for creating a more stable image.',
    'Try laying out the oscillators at different angles, such as evenly spaced, or at a fixed angle step.',
    'Try the different blend modes and adjust other parameters to find sweet spots.',
    'If you find a combination you like, find the Copy Sketch Link option in the top right and save it. You can restore this state later by pasting the URL into your browser.',
]},
];
export const lessonBySlug=(slug:string)=>lessons.find(lesson=>lesson.slug===slug);
export const spectrumDisplayBandOptions = [2, 4, 8, 16, 32, 64, 128, 256, 512] as const;

const options:Partial<Record<keyof DspParameters,readonly unknown[]>>={analysis:['fft','cwt'],spectrum:['raw','relative'],frequencyAxis:['log','linear'],mode:['stripes','timeFrequency','pressure'],amplitudeBlend:['multiply','add','maximum','blend'],rgbBlend:['multiply','screen'],palette:['spectral','mineral','temperature','mono'],rmsPulse:['off','thickness','opacity'],fftSize:[512,1024,2048,4096,8192,16384],spectrumDisplayBands:spectrumDisplayBandOptions,spectrumSource:['measured','modeled'],waveGeometry:['linear','radial'],layerLayout:['line','circle'],layerSource:['separate','combined'],pressurePropagation:['current','historical'],pressurePitchMapping:['proportional','compressed'],pressureScale:['reference','calibrated'],pressureComposition:['separated','organic','combined','domains'],pressureLayerColor:['source','mono','emission-frequency'],pressureTone:['continuous','zero-crossing'],layerRotation:['none','even','fixed']};
const finite=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;
function validateMicSettings(mic:Partial<DspMicSettings>):DspMicSettings {
  return {gainDb:finite(mic.gainDb,defaultMicSettings.gainDb,-60,24),
    visualInfluence:finite(mic.visualInfluence,defaultMicSettings.visualInfluence,0,4),
    cutoff:finite(mic.cutoff,defaultMicSettings.cutoff,40,20000),
    direction:finite(mic.direction,defaultMicSettings.direction,0,360)};
}
function validateOscillator(value:unknown,index:number):DspOscillator|null{if(!value||typeof value!=='object')return null;const item=value as Partial<DspOscillator>&{visible?:boolean},fallback=oscillator(`oscillator-${index+1}`,110*Math.pow(1.5,index)),playing=(typeof item.playing==='boolean'?item.playing:true)&&item.visible!==false;return{id:typeof item.id==='string'&&item.id?item.id:fallback.id,playing,...(typeof item.sourceVoiceKey==='string'&&item.sourceVoiceKey?{sourceVoiceKey:item.sourceVoiceKey}:{}),...(item.source==='mic'?{source:'mic' as const}:{}),...(item.mic&&typeof item.mic==='object'?{mic:validateMicSettings(item.mic)}:{}),waveform:['sine','sawtooth','square','triangle'].includes(item.waveform??'')?item.waveform!:fallback.waveform,frequency:finite(item.frequency,fallback.frequency,20,12000),levelDb:finite(item.levelDb,-9,-60,6),cutoff:finite(item.cutoff,4000,40,20000),direction:finite(item.direction,0,0,360),phase:finite(item.phase,0,0,360),band:['raw','low','mid','high'].includes(item.band??'')?item.band!:fallback.band};}
export function validateParameters(input:unknown):Partial<DspParameters>{if(!input||typeof input!=='object')return{};const candidate=input as Record<string,unknown>,output:Partial<DspParameters>={};for(const key of Object.keys(baseParameters) as (keyof DspParameters)[]){if(key==='oscillators'||key==='microphone')continue;const value=candidate[key],sample=baseParameters[key];if(typeof value===typeof sample&&(!(typeof value==='number')||Number.isFinite(value))&&(!options[key]||options[key]?.includes(value)))(output as Record<string,unknown>)[key]=value;}if(output.rasterResolution!==undefined)output.rasterResolution=validatePlaneResolution(output.rasterResolution);if(output.waveformInterval!==undefined)output.waveformInterval=Math.max(waveformIntervalRange.min,Math.min(waveformIntervalRange.max,output.waveformInterval));if(typeof candidate.pressureSpacing==='number'&&Number.isFinite(candidate.pressureSpacing)&&output.pressureScale!=='calibrated')output.pressureFieldWidth=(output.pressureFieldWidth??baseParameters.pressureFieldWidth)*100/Math.max(5,Math.min(400,candidate.pressureSpacing));if(output.pressureSpeed!==undefined)output.pressureSpeed=Math.max(.1,Math.min(100,output.pressureSpeed));if(output.pressureFieldWidth!==undefined)output.pressureFieldWidth=Math.max(pressureFieldWidthRange.min,Math.min(pressureFieldWidthRange.max,output.pressureFieldWidth));if(output.pressureDomainPersistence!==undefined)output.pressureDomainPersistence=finite(output.pressureDomainPersistence,15,0,100);if(output.pressureDomainSoftening!==undefined)output.pressureDomainSoftening=finite(output.pressureDomainSoftening,22,0,100);const legacyBlend=candidate.blend;if(output.amplitudeBlend===undefined&&['multiply','add','maximum','blend'].includes(String(legacyBlend)))output.amplitudeBlend=legacyBlend as DspParameters['amplitudeBlend'];if(output.rgbBlend===undefined){if(legacyBlend==='screen')output.rgbBlend='screen';else if(legacyBlend==='planeMultiply'||legacyBlend==='multiply')output.rgbBlend='multiply';}if(candidate.mode==='crest')output.mode='pressure';if(candidate.mode==='rings')output.mode='stripes';if(output.waveGeometry===undefined)output.waveGeometry=candidate.mode==='rings'?'radial':'linear';if(output.layerRotation===undefined&&['even','fixed'].includes(String(candidate.angleDistribution)))output.layerRotation=candidate.angleDistribution as 'even'|'fixed';if(Array.isArray(candidate.oscillators)){const ids=new Set<string>(),items=candidate.oscillators.slice(0,MAX_OSCILLATOR_SLOTS).map(validateOscillator).filter((value):value is DspOscillator=>!!value).map((item,index)=>{const id=ids.has(item.id)?`oscillator-${index+1}`:item.id;ids.add(id);return{...item,id}});output.oscillators=items;}if(candidate.microphone&&typeof candidate.microphone==='object'){const mic=candidate.microphone as Partial<DspMicrophone>&{visible?:boolean},base=baseParameters.microphone;output.microphone={enabled:(typeof mic.enabled==='boolean'?mic.enabled:base.enabled)&&mic.visible!==false,gainDb:finite(mic.gainDb,base.gainDb,-60,24),visualInfluence:finite(mic.visualInfluence,base.visualInfluence,0,4),cutoff:finite(mic.cutoff,base.cutoff,40,20000),direction:finite(mic.direction,base.direction,0,360),analyzing:typeof mic.analyzing==='boolean'?mic.analyzing:base.analyzing,monitoring:typeof mic.monitoring==='boolean'?mic.monitoring:false};}return output;}
export function migrateLegacyMicrophone(parameters:DspParameters):DspParameters {
  if (!parameters.microphone.enabled) return parameters;
  const used = new Set(parameters.oscillators.map(slot => slot.id));
  let number = parameters.oscillators.length + 1;
  while (used.has(`oscillator-${number}`)) number++;
  const slot:DspOscillator = {...oscillator(`oscillator-${number}`,110), source:'mic',
    mic:validateMicSettings(parameters.microphone)};
  return {...parameters, microphone:{...parameters.microphone, enabled:false},
    oscillators:[...parameters.oscillators.slice(0,MAX_OSCILLATOR_SLOTS-1),slot]};
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function encodeSketch(parameters:DspParameters){const changed=Object.fromEntries((Object.keys(baseParameters) as (keyof DspParameters)[]).filter(key=>!equal(parameters[key],baseParameters[key])).map(key=>[key,parameters[key]]));changed.schema=2;if(parameters.mode==='pressure')changed.layerSource=parameters.layerSource;return encodeSketchPayload(changed);}
export function decodeSketch(value:string|null):Partial<DspParameters>{if(!value||value.length>12000)return{};try{const candidate=decodeSketchPayload(value,12000) as Record<string,unknown>,output=validateParameters(candidate);if((candidate.mode==='pressure'||candidate.mode==='crest')&&candidate.schema!==2){output.pressureComposition=candidate.layerSource==='separate'?(output.pressureComposition??'separated'):'combined';output.layerSource='separate';}return output;}catch{return{}}}
