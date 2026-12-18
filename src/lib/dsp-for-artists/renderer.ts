import { nextFrameDeadline } from '../rendering/webgl-field';
import { WorkshopPressureGpu, type PressureGpuLayer } from './pressure-gpu';
import { AdaptivePlaneResolution, cpuPlaneResolution, validatePlaneResolution } from '../plane-resolution';
import { pressureClockRate, pressureVisualFrequency, referenceFieldMeters, soundSpeedMetersPerSecond } from './pressure-motion';
import { emissionFrequencyColor, PressureDomains, zeroCrossingCoverage } from './pressure-domains';
import { PressureHistory, emissionAmplitude } from './pressure-history';
import { onsetGain, visualOnsetSeconds, onsetEdgeTone, onsetDomainColor } from '../wave-onset';
import { modelOscillatorPower, spectrumPowerToDb } from './modeled-spectrum';
import { relativeSpectrum } from '../relative-spectrum';
import {activeMicSlots, micSettings, type BandFilter, type DspOscillator, type DspParameters} from './course';
import { DSP_BANDS, DSP_MAX_HZ, DSP_MIN_HZ, dspBandFrequency, type DspAnalysisFrame } from './engine';

export interface DspRendererContract {
  setParameters(parameters: DspParameters): void;
  pushFrame(frame: DspAnalysisFrame): void;
  resize(width: number, height: number, pixelRatio: number): void;
  render(now: number): void;
  destroy(): void;
}

const clamp = (value: number, low = 0, high = 1) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : low;
const spectralStops = [[5,9,25],[25,35,100],[20,135,170],[225,185,70],[255,225,135]];
const palettes: Record<string, string[]> = {
  spectral:['#183B58','#236781','#3A8C99','#83B7A4','#D4C5A0','#C88872','#9A536B','#653D67'],
  mineral:['#20374A','#405B66','#6B8588','#A3AF9E','#C8B89D','#C5A28A','#A98377','#745B60'],
  temperature:['#233D58','#426584','#7892A3','#BBC4C3','#E0D0AE','#C6A77D','#9B7658','#68535A'],
};

export function colorAt(stops: number[][], value: number) {
  if (!stops.length) return [0,0,0];
  const position = clamp(value) * .999999 * (stops.length - 1), index = Math.floor(position), fraction = position - index;
  const left = stops[index] ?? stops[0], right = stops[Math.min(stops.length - 1, index + 1)] ?? left;
  return left.map((component, channel) => Math.round(component + ((right[channel] ?? component) - component) * fraction));
}

function hexRgb(value: string) { return [1,3,5].map(offset => parseInt(value.slice(offset, offset + 2), 16)); }
export function visualSources(parameters:DspParameters) {
  const sources = parameters.oscillators.filter(slot => slot.playing).map(slot =>
    slot.source === 'mic'
      ? {id:slot.id,direction:micSettings(slot).direction,band:'raw' as const,frequency:0,phase:0,mic:true}
      : {id:slot.id,direction:slot.direction,band:slot.band,frequency:slot.frequency,phase:slot.phase,mic:false});
  if (parameters.microphone.enabled) sources.push({id:'microphone',direction:parameters.microphone.direction,band:'raw',frequency:0,phase:0,mic:true});
  return sources;
}

const relativeFrequencies = Float64Array.from({length:DSP_BANDS}, (_, index) => dspBandFrequency(index));

class SpectralState {
  private shown = new Float32Array(DSP_BANDS).fill(-120);
  private held = new Float32Array(DSP_BANDS).fill(-120);
  private lastSequence = -1;
  private lastAt = 0;
  private adaptiveReference: number | null = null;
  private adaptiveLevel: number | null = null;
  private adaptiveGain = 0;

  update(frame: DspAnalysisFrame, parameters: DspParameters) {
    const measured = parameters.analysis === 'cwt' && frame.cwtBandsDb ? frame.cwtBandsDb : frame.fftBandsDb;
    this.updateValues(frame.sequence,frame.timestamp,measured,parameters);
  }

  updateValues(sequence:number,timestamp:number,measured:Float32Array,parameters:DspParameters) {
    if (sequence === this.lastSequence) return;
    this.lastSequence = sequence;
    const dt = this.lastAt ? Math.max(.001, Math.min(.5, (timestamp - this.lastAt) / 1000)) : .05;
    this.lastAt = timestamp;
    const smooth = parameters.response, tau = smooth === 0 ? 0 : .05 * smooth / (1 - smooth), alpha = tau === 0 ? 1 : 1 - Math.exp(-dt / tau);
    const release = parameters.persistence === 0 ? 1 : 1 - Math.exp(-dt / (4 * parameters.persistence));
    let total = 0;
    for (let index = 0; index < DSP_BANDS; index++) {
      const value = Number.isFinite(measured[index]) ? measured[index] : -120;
      this.held[index] = value >= this.held[index] ? value : this.held[index] + (value - this.held[index]) * release;
      this.shown[index] += (this.held[index] - this.shown[index]) * alpha;
      total += value;
    }
    const current = total / DSP_BANDS;
    if (parameters.adaptive) {
      if (this.adaptiveReference === null) this.adaptiveReference = this.adaptiveLevel = current;
      const follow = 1 - Math.exp(-dt / (current > (this.adaptiveLevel ?? current) ? 3 : 12));
      this.adaptiveLevel! += (current - this.adaptiveLevel!) * follow;
      this.adaptiveGain = clamp(this.adaptiveReference - this.adaptiveLevel!, -18, 18) * parameters.adaptation;
    } else this.adaptiveGain = 0;
  }

  allValues(parameters: DspParameters): Record<BandFilter, Float32Array> {
    const base = new Float32Array(DSP_BANDS);
    const relative = parameters.spectrum === 'relative'
      ? relativeSpectrum(this.shown, relativeFrequencies)
      : null;
    const floor = -95 + parameters.gate;
    for (let index = 0; index < DSP_BANDS; index++) {
      const db = this.shown[index];
      if (parameters.gate > 0 && db < floor) continue;
      const intensity = relative ? relative[index] : parameters.fixedDb ? clamp((db - parameters.dbFloor) / Math.max(1, parameters.dbCeiling - parameters.dbFloor)) : clamp((db + parameters.exposure + this.adaptiveGain + 72) / 54);
      base[index] = Math.pow(intensity, parameters.contrast);
    }
    const channels = {raw:base,low:new Float32Array(base),mid:new Float32Array(base),high:new Float32Array(base)};
    for(let index=0;index<DSP_BANDS;index++){const frequency=dspBandFrequency(index);if(frequency>350)channels.low[index]=0;if(frequency<350||frequency>1500)channels.mid[index]=0;if(frequency<1500)channels.high[index]=0;}
    if(parameters.diffusion<=0)return channels;
    const sigma=parameters.diffusion*1.8,radius=Math.ceil(3*sigma);
    for(const channel of Object.keys(channels) as BandFilter[]){const input=channels[channel],output=new Float32Array(DSP_BANDS);for(let index=0;index<DSP_BANDS;index++){let sum=0,weight=0;for(let other=Math.max(0,index-radius);other<=Math.min(DSP_BANDS-1,index+radius);other++){const w=Math.exp(-.5*((other-index)/sigma)**2);sum+=input[other]*w;weight+=w;}output[index]=sum/weight;}channels[channel]=output;}
    return channels;
  }

  values(channel:BandFilter,parameters:DspParameters){return this.allValues(parameters)[channel];}
}

const SOUND_SPEED_METERS_PER_SECOND=soundSpeedMetersPerSecond;
const PLANE_SPATIAL_SCALE_METERS=referenceFieldMeters;
const PLANE_PLAYBACK_RATE=pressureClockRate;
const VIRTUAL_LISTENER={x:.25,y:.15};
type PhysicalSource=({kind:'oscillator';oscillator:DspOscillator; emittedHz:number; alignmentOffset?: number; onsetGain?: number}|{kind:'microphone';id:string;influence:number;history?:MicHistory})&{direction:number;index:number;count:number};

export function layerDirectionDegrees(sourceDirection:number,index:number,count:number,parameters:Pick<DspParameters,'layerLayout'|'layerRotation'|'angleStep'|'angleOffset'>){if(parameters.layerLayout==='line')return sourceDirection+parameters.angleOffset;const direction=parameters.layerRotation==='even'?index*360/Math.max(1,count):parameters.layerRotation==='fixed'?index*parameters.angleStep:0;return direction+parameters.angleOffset;}
export function layerOrigin(index:number,count:number,parameters:Pick<DspParameters,'layerLayout'|'layoutRadius'|'xSpacing'|'ySpacing'|'layerRotation'|'angleStep'|'angleOffset'>){if(parameters.layerLayout==='circle'){const angle=layerDirectionDegrees(0,index,count,parameters)*Math.PI/180;return{x:parameters.layoutRadius*Math.cos(angle),y:parameters.layoutRadius*Math.sin(angle)};}const offset=index-(count-1)/2;return{x:offset*parameters.xSpacing,y:offset*parameters.ySpacing};}

export function physicalWavelength(frequency:number,soundSpeed=SOUND_SPEED_METERS_PER_SECOND){return soundSpeed/frequency;}
export function oscillatorPressure(waveform:OscillatorType,frequency:number,time:number,phaseRadians=0){const angle=2*Math.PI*frequency*time+phaseRadians;if(waveform==='square')return Math.sin(angle)>=0?1:-1;if(waveform==='sawtooth'){const cycle=angle/(2*Math.PI);return 2*(cycle-Math.floor(cycle+.5));}if(waveform==='triangle')return 2/Math.PI*Math.asin(Math.sin(angle));return Math.sin(angle);}
export function travelingWaveTime(elapsed:number,distanceMeters:number,soundSpeed=SOUND_SPEED_METERS_PER_SECOND){return elapsed-distanceMeters/soundSpeed;}
export function directionalDistanceMeters(x:number,y:number,directionDegrees:number,spatialScale:number){const radians=directionDegrees*Math.PI/180;return(Math.cos(radians)*x+Math.sin(radians)*y+Math.SQRT2/2)*spatialScale;}
export function virtualListenerDistanceMeters(directionDegrees:number){return directionalDistanceMeters(VIRTUAL_LISTENER.x,VIRTUAL_LISTENER.y,directionDegrees,PLANE_SPATIAL_SCALE_METERS);}
export function modeledOscillatorPressureAtListener(source:DspOscillator,time:number,angleOffset=0){const delay=virtualListenerDistanceMeters(source.direction+angleOffset)/SOUND_SPEED_METERS_PER_SECOND,level=.35*Math.pow(10,source.levelDb/20);return level*oscillatorPressure(source.waveform,source.frequency,time-delay,source.phase*Math.PI/180);}
export function combineSpectrumIntensities(values:ArrayLike<number>,blend:DspParameters['amplitudeBlend'],blendAmount:number,excludeQuietValues=false){if(!values.length)return 0;let sum=0,maximum=0,product=1,active=0;for(let index=0;index<values.length;index++){const value=values[index];maximum=Math.max(maximum,value);if(!excludeQuietValues||value>=1e-4){sum+=value;product*=value;active++;}}const added=active?sum/active:0,multiplied=active?Math.pow(product,1/active):0;if(blend==='add')return added;if(blend==='maximum')return maximum;if(blend==='blend')return added*(1-blendAmount)+multiplied*blendAmount;return multiplied;}
export function pressureLayerSignal<T>(sources:readonly T[],layerIndex:number,delayedTime:number,layerSource:DspParameters['layerSource'],signalAt:(source:T,time:number)=>number){if(layerSource==='separate')return sources[layerIndex]===undefined?0:signalAt(sources[layerIndex],delayedTime);let mixed=0;for(const source of sources)mixed+=signalAt(source,delayedTime);return mixed;}
export function separatedPressureColor(signedPressure:number,sourceColor:readonly number[],monochrome:boolean){const intensity=(clamp(signedPressure,-1,1)+1)/2;if(monochrome){const value=255*intensity;return[value,value,value];}const midpoint=[sourceColor[0]??0,sourceColor[1]??0,sourceColor[2]??0],negative=midpoint.map(value=>value*.15),positive=midpoint.map(value=>value+(255-value)*.85);return colorAt([negative,midpoint,positive],intensity);}
function compositeSeparatedPressureColor(result:number[],color:readonly number[],blend:DspParameters['rgbBlend']){for(let channel=0;channel<3;channel++){const layer=color[channel]??0;result[channel]=blend==='screen'?255-(255-result[channel])*(255-layer)/255:result[channel]*layer/255;}return result;}
export function compositeSeparatedPressureColors(colors:readonly(readonly number[])[],blend:DspParameters['rgbBlend']){const result=blend==='screen'?[0,0,0]:[255,255,255];for(const color of colors)compositeSeparatedPressureColor(result,color,blend);return result;}
export function monochromeSourceLuminance(identity:string){const numbered=identity.match(/(?:oscillator|electric-sea)-(\d+)$/),levels=[32,80,128,176,224,56,104,152];if(numbered)return levels[(Number(numbered[1])-1)%levels.length];let hash=2166136261;for(let index=0;index<identity.length;index++){hash^=identity.charCodeAt(index);hash=Math.imul(hash,16777619);}return 32+(hash>>>0)%193;}

export function resampleSpectrumDisplay(values: Float32Array, count: number) {
  if (values.length === count) return values;

  const output = new Float32Array(count);
  if (count < values.length) {
    // Retain narrow peaks when several analysis bands map to one display band.
    for (let index = 0; index < values.length; index++) {
      const band = Math.round(index * (count - 1) / (values.length - 1));
      output[band] = Math.max(output[band], values[index]);
    }
    return output;
  }

  for (let band = 0; band < count; band++) {
    const position = band * (values.length - 1) / (count - 1);
    const left = Math.floor(position);
    const right = Math.min(values.length - 1, left + 1);
    output[band] = values[left] + (values[right] - values[left]) * (position - left);
  }
  return output;
}

interface SpectrumGeometryLayer{angle:number;cos:number;sin:number;x:number;y:number;channel:BandFilter;positions:Float32Array}

type OscillatorSource = Extract<PhysicalSource, {kind: 'oscillator'}>;

function usesDefaultPressureMotion(parameters: DspParameters) {
  return parameters.pressurePitchMapping === 'proportional' &&
    parameters.pressureSpeed === 1 && parameters.pressureScale === 'reference' &&
    parameters.pressureFieldWidth === referenceFieldMeters;
}

class MicHistory {
  private samples: Float32Array;
  private initialAttack: Float32Array;
  write = 0;
  oldest = 0;
  playhead = 0;
  reference = .02;
  amplitude = 0;

  constructor(readonly rate:number) {
    this.samples = new Float32Array(Math.round(rate*8));
    this.initialAttack = new Float32Array(Math.ceil(rate*visualOnsetSeconds));
  }

  append(block:Float32Array, dt:number, smoothOnset=false) {
    let energy = 0, peak = 0;
    for (const sample of block) {
      energy += sample*sample;
      peak = Math.max(peak,Math.abs(sample));
      const gain = smoothOnset ? onsetGain(this.write / this.rate) : 1;
      if (this.write < this.initialAttack.length) this.initialAttack[this.write] = gain;
      this.samples[this.write % this.samples.length] = sample * gain;
      this.write++;
    }
    this.oldest = Math.max(0,this.write-this.samples.length);
    this.playhead = this.write-2;
    const level = Math.max(Math.sqrt(energy/block.length)*2.5,peak*.35);
    this.amplitude = level;
    const silent = level < .0015;
    const target = silent ? .02 : Math.max(.006,level);
    const tau = silent ? .12 : target > this.reference ? .025 : .35;
    this.reference += (target-this.reference)*(1-Math.exp(-dt/tau));
  }

  gpuSamples(minOffset:number,maxOffset:number,influence:number) {
    const first=Math.max(this.oldest,Math.floor(this.playhead+minOffset*this.rate)-1);
    const last=Math.min(this.write-1,Math.ceil(this.playhead+maxOffset*this.rate)+1);
    const samples=new Float32Array(Math.max(0,last-first+1)*2);
    for(let i=first;i<=last;i++){
      samples[(i-first)*2]=this.samples[i%this.samples.length]*influence;
      samples[(i-first)*2+1]=i<this.initialAttack.length?this.initialAttack[i]:1;
    }
    return {rate:this.rate,firstOffset:(first-this.playhead)/this.rate,samples,level:this.amplitude*influence};
  }

  attackAt(offset:number) {
    const position = this.playhead+offset*this.rate, left = Math.floor(position);
    if (left<this.oldest || left+1>=this.write) return 0;
    if (left>=this.initialAttack.length) return 1;
    const a = this.initialAttack[left], b = this.initialAttack[left+1] ?? 1;
    return a+(b-a)*(position-left);
  }

  at(offset:number) {
    const position = this.playhead+offset*this.rate, left = Math.floor(position);
    if (left<this.oldest || left+1>=this.write) return 0;
    const a = this.samples[left%this.samples.length], b = this.samples[(left+1)%this.samples.length];
    return a+(b-a)*(position-left);
  }
}

export function renderZeroCrossing(pixels: Uint8ClampedArray, pressure: Float64Array, size: number, attack?: Float32Array) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      const left = pressure[y * size + Math.max(0,x-1)];
      const right = pressure[y * size + Math.min(size-1,x+1)];
      const top = pressure[Math.max(0,y-1) * size + x];
      const bottom = pressure[Math.min(size-1,y+1) * size + x];
      // Match Wave Interference's local gradient and smoothstep transition.
      const gradient = (Math.abs(right-left) + Math.abs(bottom-top)) * .35;
      const tone = Math.round(255 * onsetEdgeTone(zeroCrossingCoverage(pressure[index],gradient),attack?.[index]??1));
      const offset = index * 4;
      pixels[offset] = pixels[offset+1] = pixels[offset+2] = tone;
    }
  }
}

function frequencyTint(samples: Float32Array, colors: number[][], pressure: number) {
  let weight = 0, red = 0, green = 0, blue = 0;
  for (let i=0;i<samples.length;i++) {
    const amount = Math.abs(samples[i]);
    weight += amount;
    red += colors[i][0]*amount; green += colors[i][1]*amount; blue += colors[i][2]*amount;
  }
  return weight > 0 ? [red,green,blue].map(channel => {
    const value = channel/weight;
    return pressure < 0 ? value*(1+pressure) : value+(255-value)*pressure;
  }) : [127.5,127.5,127.5];
}

class PlaneState {
  private fieldMeters = referenceFieldMeters;
  pressureSlice = new Float64Array(0);
  pressureLayerSlices: {values: Float32Array; color: string}[] = [];
  private motionKey = '';
  private activeOnsets = new Map<string, number>();
  private delayScale = 1;
  private emissions = new Map<string, {source: OscillatorSource; history: PressureHistory; stoppedAt?: number}>();
  private size=540;
  private elapsed=0;
  private previous=0;
  private pulseEnvelope=0;
  private imageData:ImageData|null=null;
  private domains = new PressureDomains();
  private pressureHistoryBuckets: {emissions: ReturnType<PressureHistory['at']>[]; colors: Uint32Array}[] = [];
  private pressureGeometryKey = '';
  private pressureTravel: {seconds: Float64Array; maximum: number}[] = [];
  private edgePressure: Float64Array | undefined;
  private edgeAttack: Float32Array | undefined;
  private canvas=document.createElement('canvas');
  private context:CanvasRenderingContext2D;
  private mixedPressure = new Float64Array(0);
  private microphones = new Map<string,MicHistory>();
  private compositeRange:[number,number]=[0,0];
  private gpu:WorkshopPressureGpu|null=null;
  private gpuFailed=false;
  private gpuDomainsFailed=false;
  private forceCpu=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('renderer')==='cpu';
  backend='cpu';
  gpuError='';
  layerCount=0;
  sourceKeys='';
  private lastRangeTime=-Infinity;
  get actualRaster(){return this.backend==='webgl'&&this.gpu?this.gpu.canvas.width:this.canvas.width;}
  canGpu(parameters:DspParameters){return !this.forceCpu&&!this.gpuFailed&&!(parameters.pressureComposition==='domains'&&this.gpuDomainsFailed);}
  retryAutoGpu(parameters:DspParameters){if(parameters.pressureComposition==='domains')this.gpuDomainsFailed=false;else this.gpuFailed=false;}
  destroy(){this.gpu?.destroy();this.gpu=null;this.canvas.width=this.canvas.height=0;}

  constructor(){this.canvas.width=this.size;this.canvas.height=this.size;this.context=this.canvas.getContext('2d',{alpha:false})!;}
  resize(size:number, fieldMeters=referenceFieldMeters){this.fieldMeters=fieldMeters;if(size===this.size)return;this.size=size;this.imageData=null;}

  push(frame:DspAnalysisFrame,parameters:DspParameters){const seconds=this.previous?Math.max(0,(frame.timestamp-this.previous)/1000):.05;const dt=Math.min(.1,Math.max(.001,seconds));this.previous=frame.timestamp;this.elapsed+=seconds*PLANE_PLAYBACK_RATE;this.updateMotion(parameters);this.trackOnsets(parameters);this.recordEmissions(parameters);const target=clamp(frame.rms/.075),tau=target>this.pulseEnvelope?.045:.3;this.pulseEnvelope+=(target-this.pulseEnvelope)*(1-Math.exp(-dt/tau));
    const active = new Set(activeMicSlots(parameters).map(slot => slot.id));
    if (parameters.microphone.enabled) active.add('microphone');
    for (const id of this.microphones.keys()) if (!active.has(id)) this.microphones.delete(id);
    for (const id of active) {
      const samples = id === 'microphone' ? frame.microphoneSamples : frame.slotMicrophoneSamples?.[id];
      if (!samples?.length) continue;
      let history = this.microphones.get(id);
      if (!history || history.rate !== frame.sampleRate) {
        history = new MicHistory(frame.sampleRate);
        this.microphones.set(id,history);
      }
      history.append(samples,dt,parameters.smoothOnset);
    }
  }

  get time() { return this.elapsed; }

  renderAt(parameters: DspParameters, time: number, sliceOnly: boolean, alignment = '', refreshSlice=true) {
    const liveTime = this.elapsed;
    this.elapsed = time;
    try {
      return this.render(parameters, sliceOnly, alignment, refreshSlice);
    } finally {
      this.elapsed = liveTime;
    }
  }

  render(parameters:DspParameters, sliceOnly = false, alignment = '', refreshSlice=true):HTMLCanvasElement{this.updateMotion(parameters);const size=this.size,ctx=this.context,sources=this.propagationSources(parameters);
    if(!sliceOnly){this.layerCount=sources.length;this.sourceKeys=sources.map(source=>source.kind==='oscillator'?this.emissionKey(source):source.id).join('|');}
    const reference = sources.find(source => source.kind === 'oscillator' &&
      source.oscillator.playing && source.oscillator.id === alignment);
    if (reference?.kind === 'oscillator') {
      const frequency = reference.oscillator.frequency;
      // Align the carrier while retaining the snapshot time for other sources and emission history.
      const cycles = this.elapsed * frequency;
      reference.alignmentOffset = (cycles - Math.floor(cycles)) / frequency;
    }
    if(!sliceOnly&&this.tryRenderGpu(parameters,sources)){
      // Only the cross-section and a sparse diagnostic sample need CPU pressure.
      if(refreshSlice)this.render(parameters,true,alignment);
      if(this.elapsed-this.lastRangeTime>=.001||this.elapsed<this.lastRangeTime){this.compositeRange=this.samplePressureRange(parameters,sources);this.lastRangeTime=this.elapsed;}
      return this.gpu!.canvas;
    }
    if(!sliceOnly&&size>720){this.resize(720,this.fieldMeters);return this.render(parameters,false,alignment,refreshSlice);}
    if(!sliceOnly){
      this.backend='cpu';
      if(this.canvas.width!==size){this.canvas.width=this.canvas.height=size;this.imageData=null;}
      this.imageData??=ctx.createImageData(size,size);
    }
    const pixels=this.imageData?.data??new Uint8ClampedArray(0),screen=parameters.rgbBlend==='screen'&&(parameters.pressureLayerColor==='mono'||parameters.palette!=='mono'),pulse=this.pulseEnvelope*parameters.rmsPulseDepth,colorPulse=parameters.rmsLuminosity?this.pulseEnvelope*parameters.colorPulseDepth:0,gain=Math.pow(10,parameters.exposure/40),states=sources.map((source,index)=>({source,color:parameters.pressureLayerColor==='mono'?this.monochromeColor(source):this.sourceColor(index,sources.length,parameters.palette),geometry:this.geometry(source,parameters),amplitude:this.sourceAmplitude(source)})),samples=new Float32Array(states.length);let minimum=Infinity,maximum=-Infinity;
    const zeroCrossing = !sliceOnly && parameters.pressureComposition === 'combined' &&
      parameters.pressureLayerColor === 'mono' && parameters.pressureTone === 'zero-crossing';
    if (zeroCrossing && this.edgePressure?.length !== size * size) {
      this.edgePressure = new Float64Array(size * size);
      this.edgeAttack = new Float32Array(size * size);
    }
    const edgePressure = zeroCrossing ? this.edgePressure : undefined;
    const edgeAttack = zeroCrossing ? this.edgeAttack : undefined;
    const sampledAttacks = zeroCrossing ? new Float32Array(states.length) : undefined;
    const historical = parameters.pressurePropagation === 'historical';
    const dominant = parameters.pressureComposition === 'domains';
    const domainFrame = dominant && !sliceOnly;
    const frequencyColor = !sliceOnly && parameters.pressureLayerColor === 'emission-frequency';
    const showSourceColors = parameters.pressureLayerColor !== 'mono';
    const combined = !dominant && parameters.layerSource === 'combined' && sources.length > 1;
    const domainScores = domainFrame ? new Float64Array(states.length) : null;
    const domainPhases = domainFrame ? new Float64Array(states.length) : null;
    const pixelColors = domainFrame || frequencyColor ? new Uint32Array(states.length) : null;
    const sampledColors = frequencyColor && !domainFrame ? states.map(() => [0,0,0]) : null;
    const staticColors = pixelColors ? states.map(({color}) => (Math.round(color[0])<<16)|(Math.round(color[1])<<8)|Math.round(color[2])) : [];
    const currentFrequencyColors = frequencyColor ? sources.map(source =>
      source.kind === 'oscillator' ? emissionFrequencyColor(source.emittedHz) : undefined) : [];
    if (domainFrame) this.domains.begin(size,sources.map(source =>
      source.kind === 'oscillator' ? 'osc:'+this.emissionKey(source) : 'mic:'+source.id));
    else if (!sliceOnly) this.domains.begin(0,[]);
    const sampleMixedPressure = !sliceOnly && !historical && combined && usesDefaultPressureMotion(parameters)
      ? this.prepareMixedPressure(sources, states.map(state => state.geometry))
      : null;
    if (!sliceOnly) this.cachePressureTravel(states);
    const domainSamplers = domainScores && domainPhases && pixelColors
      ? this.prepareDomainSamplers(states, historical, frequencyColor, currentFrequencyColors,
        staticColors, domainScores, domainPhases, pixelColors)
      : null;
    const samplers = sliceOnly || domainSamplers ? null : this.preparePressureSamplers(states, historical,
      combined, sampleMixedPressure, frequencyColor, staticColors, currentFrequencyColors, pixelColors, sampledAttacks);
    const useSeparatedColors = parameters.pressureComposition === 'separated' && showSourceColors;
    const sourceColorStops = useSeparatedColors && !frequencyColor ? states.map(({color}) => [
      color.map(value => value * .15),
      color,
      color.map(value => value + (255 - value) * .85),
    ]) : [];
    const screenSeparatedColors = parameters.rgbBlend === 'screen';
    if (this.pressureSlice.length !== size) this.pressureSlice = new Float64Array(size);
    this.pressureLayerSlices.length = states.length;
    for (const [index, {color}] of states.entries()) {
      const existing = this.pressureLayerSlices[index];
      this.pressureLayerSlices[index] = {
        values: existing?.values.length === size ? existing.values : new Float32Array(size),
        color: `rgba(${color.join(',')},.5)`,
      };
    }
    const sliceY = Math.floor(size / 2) + .5;
    const firstSlicePixel = Math.floor(sliceY) * size;
    const firstPixel = sliceOnly ? firstSlicePixel : 0;
    const endPixel = sliceOnly ? firstPixel + size : size * size;
    for (let pixel = firstPixel; pixel < endPixel; pixel++) {
      const columnIndex = pixel % size;
      const offset = pixel * 4;
      let sum = 0;
      for (let index = 0; index < states.length; index++) {
        if (domainSamplers) {
          const value = domainSamplers[index](pixel);
          samples[index] = value;
          sum += value;
          continue;
        }
        const sampler = samplers?.[index];
        let value: number;
        if (sampler) value = sampler(pixel);
        else {
          const {source, geometry} = states[index];
          const time = travelingWaveTime(this.elapsed, this.distanceMeters(columnIndex + .5, sliceY, geometry));
          value = historical ? this.historicalPressure(source, sources, time, combined)
            : combined ? this.sumPressureSources(sources, time) : this.sourceSignalAt(source, time);
        }
        samples[index] = value;
        sum += value;

        const rgb = sampledColors?.[index];
        if (rgb && pixelColors) {
          const color = pixelColors[index];
          rgb[0] = color >> 16;
          rgb[1] = (color >> 8) & 255;
          rgb[2] = color & 255;
        }
      }
      if (pixel >= firstSlicePixel && pixel < firstSlicePixel + size) {
        this.pressureSlice[columnIndex] = sum;
        for (let index = 0; index < samples.length; index++) {
          this.pressureLayerSlices[index].values[columnIndex] = samples[index];
        }
      }
      if (sliceOnly) continue;
      minimum = Math.min(minimum, sum);
      maximum = Math.max(maximum, sum);
      if (domainScores && domainPhases && pixelColors) {
        this.domains.choose(pixel,domainScores,pixelColors,domainPhases,parameters.pressureDomainPersistence/100);
        continue;
      }
    if(edgePressure){edgePressure[pixel]=sum;if(edgeAttack&&sampledAttacks){let attack=0;for(const value of sampledAttacks)attack=Math.max(attack,value);edgeAttack[pixel]=attack;}pixels[offset+3]=255;continue;}if(parameters.pressureComposition==='combined'){let normalized=clamp(sum*gain,-1,1);if(parameters.rmsPulse==='thickness')normalized=Math.sign(normalized)*(1-Math.pow(1-Math.abs(normalized),1+pulse));else if(parameters.rmsPulse==='opacity')normalized=clamp(normalized*(1+pulse),-1,1);const grayscale=127.5+127.5*normalized,color=parameters.pressureLayerColor==='mono'?[grayscale,grayscale,grayscale]:sampledColors?frequencyTint(samples,sampledColors,normalized):colorAt(spectralStops,.5+.5*normalized);pixels[offset]=color[0];pixels[offset+1]=color[1];pixels[offset+2]=color[2];
      }else if(parameters.pressureComposition==='organic'){let signed=clamp(sum*gain,-1,1);if(parameters.rmsPulse==='thickness')signed=Math.sign(signed)*(1-Math.pow(1-Math.abs(signed),1+pulse));else if(parameters.rmsPulse==='opacity')signed=clamp(signed*(1+pulse),-1,1);const strength=clamp(Math.max(0,signed)*(1+colorPulse));let weight=0,red=0,green=0,blue=0;for(let layerIndex=0;layerIndex<states.length;layerIndex++){const contribution=Math.max(0,samples[layerIndex]*gain),color=sampledColors?.[layerIndex]??states[layerIndex].color;weight+=contribution;red+=color[0]*contribution;green+=color[1]*contribution;blue+=color[2]*contribution;}const color=weight>0?[red/weight,green/weight,blue/weight]:[0,0,0];if(screen){pixels[offset]=strength*color[0];pixels[offset+1]=strength*color[1];pixels[offset+2]=strength*color[2];}else{pixels[offset]=255-strength*(255-color[0]);pixels[offset+1]=255-strength*(255-color[1]);pixels[offset+2]=255-strength*(255-color[2]);}
      } else if (useSeparatedColors) {
        let red = screenSeparatedColors ? 0 : 255;
        let green = red;
        let blue = red;
        for (let layerIndex = 0; layerIndex < states.length; layerIndex++) {
          let signed = clamp(samples[layerIndex] * gain, -1, 1);
          if (parameters.rmsPulse === 'thickness') signed = Math.sign(signed) * (1 - Math.pow(1 - Math.abs(signed), 1 + pulse));
          else if (parameters.rmsPulse === 'opacity') signed = clamp(signed * (1 + pulse), -1, 1);
          if (colorPulse) signed = clamp(signed * (1 + colorPulse), -1, 1);
          const position = clamp((signed + 1) / 2) * .999999 * 2;
          const index = Math.floor(position);
          const fraction = position - index;
          const dynamic = sampledColors?.[layerIndex];
          let layerRed: number, layerGreen: number, layerBlue: number;
          if (dynamic) {
            const multiplier = index === 0 ? .15 + .85*fraction : 1 - .85*fraction;
            const highlight = index === 0 ? 0 : 255*.85*fraction;
            layerRed = Math.round(dynamic[0]*multiplier+highlight);
            layerGreen = Math.round(dynamic[1]*multiplier+highlight);
            layerBlue = Math.round(dynamic[2]*multiplier+highlight);
          } else {
            const left = sourceColorStops[layerIndex][index];
            const right = sourceColorStops[layerIndex][index + 1];
            layerRed = Math.round(left[0] + (right[0] - left[0]) * fraction);
            layerGreen = Math.round(left[1] + (right[1] - left[1]) * fraction);
            layerBlue = Math.round(left[2] + (right[2] - left[2]) * fraction);
          }
          if (screenSeparatedColors) {
            red = 255 - (255 - red) * (255 - layerRed) / 255;
            green = 255 - (255 - green) * (255 - layerGreen) / 255;
            blue = 255 - (255 - blue) * (255 - layerBlue) / 255;
          } else {
            red = red * layerRed / 255;
            green = green * layerGreen / 255;
            blue = blue * layerBlue / 255;
          }
        }
        pixels[offset] = red;
        pixels[offset + 1] = green;
        pixels[offset + 2] = blue;
      }else{const color=parameters.rgbBlend==='screen'?[0,0,0]:[255,255,255];for(let layerIndex=0;layerIndex<states.length;layerIndex++){const state=states[layerIndex];let signed=clamp(samples[layerIndex]*gain,-1,1);if(parameters.rmsPulse==='thickness')signed=Math.sign(signed)*(1-Math.pow(1-Math.abs(signed),1+pulse));else if(parameters.rmsPulse==='opacity')signed=clamp(signed*(1+pulse),-1,1);if(colorPulse)signed=clamp(signed*(1+colorPulse),-1,1);compositeSeparatedPressureColor(color,separatedPressureColor(signed,state.color,parameters.pressureLayerColor==='mono'),parameters.rgbBlend);}pixels[offset]=color[0];pixels[offset+1]=color[1];pixels[offset+2]=color[2];}pixels[offset+3]=255;}
    if (sliceOnly) return this.canvas;
    if (domainFrame) this.domains.render(pixels,parameters.pressureDomainCleanup,parameters.pressureDomainSoftening/100,parameters.pressureTone==='zero-crossing');
    if (edgePressure) renderZeroCrossing(pixels,edgePressure,size,edgeAttack);
    this.compositeRange=states.length?[minimum,maximum]:[0,0];ctx.putImageData(this.imageData!,0,0);return this.canvas;}

  private tryRenderGpu(parameters:DspParameters,sources:PhysicalSource[]) {
    if(!this.canGpu(parameters))return false;
    try {
      if(this.gpu&&this.gpu.canvas.width!==this.size){this.gpu.destroy();this.gpu=null;}
      this.gpu??=new WorkshopPressureGpu(this.size);
      const geometries=sources.map(source=>this.geometry(source,parameters));
      const edge=this.size-.5;
      let minOffset=0,maxOffset=0;
      for(const geometry of geometries){
        for(const [x,y] of [[.5,.5],[.5,edge],[edge,.5],[edge,edge]]){
          const offset=-this.distanceMeters(x,y,geometry)/SOUND_SPEED_METERS_PER_SECOND;
          minOffset=Math.min(minOffset,offset);maxOffset=Math.max(maxOffset,offset);
        }
      }
      const layers:PressureGpuLayer[]=sources.map((source,index)=>{
        const g=geometries[index],rgb=parameters.pressureLayerColor==='mono'?this.monochromeColor(source):this.sourceColor(index,sources.length,parameters.palette);
        const layer:PressureGpuLayer={key:source.kind==='oscillator'?'osc:'+this.emissionKey(source):'mic:'+source.id,geometry:[g.sourceX/this.size,g.sourceY/this.size,g.dx,g.dy],color:(Math.round(rgb[0])<<16)|(Math.round(rgb[1])<<8)|Math.round(rgb[2])};
        if(source.kind==='microphone'){
          layer.microphone=source.history?.gpuSamples(minOffset,maxOffset,source.influence)??{rate:48000,firstOffset:0,samples:new Float32Array(0),level:0};
        }else{
          const oscillator=source.oscillator;
          layer.current={frequency:oscillator.frequency,phase:oscillator.phase*Math.PI/180,amplitude:this.sourceAmplitude(source),waveform:oscillator.waveform,attack:source.onsetGain??1,emittedHz:source.emittedHz,alignment:source.alignmentOffset??0,history:parameters.pressurePropagation==='historical'?this.emissions.get(this.emissionKey(source))?.history.snapshot()??[]:[]};
        }
        return layer;
      });
      if(!this.gpu.render(layers,parameters,this.elapsed,this.delayScale,this.pulseEnvelope))throw Error('Pressure GPU draw failed');
      this.backend='webgl';this.gpuError='';return true;
    }catch(error){
      this.gpuError=String(error);
      if(parameters.pressureComposition==='domains')this.gpuDomainsFailed=true;else this.gpuFailed=true;
      this.gpu?.destroy();this.gpu=null;return false;
    }
  }

  private samplePressureRange(parameters:DspParameters,sources:PhysicalSource[]):[number,number] {
    const geometries=sources.map(source=>this.geometry(source,parameters));
    const combined=parameters.pressureComposition!=='domains'&&parameters.layerSource==='combined'&&sources.length>1;
    let minimum=Infinity,maximum=-Infinity;
    // Diagnostic only: no synchronous GPU readback, even at 2160.
    for(let y=0;y<24;y++)for(let x=0;x<24;x++){
      let sum=0;
      for(let i=0;i<sources.length;i++){
        const source=sources[i],time=travelingWaveTime(this.elapsed,this.distanceMeters((x+.5)*this.size/24,(y+.5)*this.size/24,geometries[i]));
        sum+=parameters.pressurePropagation==='historical'?this.historicalPressure(source,sources,time,combined):combined?this.sumPressureSources(sources,time):this.sourceSignalAt(source,time);
      }
      minimum=Math.min(minimum,sum);maximum=Math.max(maximum,sum);
    }
    return sources.length?[minimum,maximum]:[0,0];
  }

  diagnostics(){
    let microphoneLagSamples = 0;
    for (const history of this.microphones.values()) {
      microphoneLagSamples = Math.max(microphoneLagSamples,history.write-2-history.playhead);
    }
    return {range:this.compositeRange,microphoneLagSamples};
  }

  private trackOnsets(parameters: DspParameters) {
    const active = new Set(parameters.oscillators.filter(slot => slot.playing && slot.source !== 'mic').map(slot => slot.sourceVoiceKey ?? slot.id));
    for (const key of this.activeOnsets.keys()) if (!active.has(key)) this.activeOnsets.delete(key);
    for (const key of active) if (!this.activeOnsets.has(key)) this.activeOnsets.set(key, this.elapsed);
  }

  private sources(parameters:DspParameters):PhysicalSource[] {
    const slots = parameters.oscillators.filter(slot => slot.playing);
    const count = slots.length + Number(parameters.microphone.enabled);
    const sources = slots.map((slot,index):PhysicalSource => {
      const mic = slot.source === 'mic' ? micSettings(slot) : undefined;
      const direction = layerDirectionDegrees(mic?.direction ?? slot.direction,index,count,parameters);
      if (mic) return {kind:'microphone',id:slot.id,influence:mic.visualInfluence,history:this.microphones.get(slot.id),index,count,direction};
      const oscillator = usesDefaultPressureMotion(parameters) ? slot : {
        ...slot, frequency: pressureVisualFrequency(slot.frequency,parameters)/pressureClockRate,
      };
      const start = this.activeOnsets.get(slot.sourceVoiceKey ?? slot.id) ?? 0;
      const gain = parameters.smoothOnset && parameters.pressurePropagation === 'current' ? onsetGain(this.elapsed-start, visualOnsetSeconds*PLANE_PLAYBACK_RATE) : 1;
      return {kind:'oscillator',oscillator,emittedHz:slot.frequency,index,count,direction,onsetGain:gain};
    });
    if (parameters.microphone.enabled) sources.push({
      kind:'microphone',id:'microphone',influence:parameters.microphone.visualInfluence,
      history:this.microphones.get('microphone'),index:slots.length,count,
      direction:layerDirectionDegrees(parameters.microphone.direction,slots.length,count,parameters),
    });
    return sources;
  }
  private updateMotion(parameters: DspParameters) {
    const key = [parameters.pressurePitchMapping, parameters.pressureSpeed, parameters.pressureScale].join(':');
    if (key !== this.motionKey) {
      this.emissions.clear();
      this.motionKey = key;
    }
    this.delayScale = (this.fieldMeters / referenceFieldMeters) * (1 / parameters.pressureSpeed);
  }

  private emissionKey(source: OscillatorSource) {
    return source.oscillator.sourceVoiceKey ?? source.oscillator.id;
  }

  private propagationDelay(source: OscillatorSource, parameters: DspParameters) {
    const geometry = this.geometry(source, parameters);
    const edge = this.size - .5;
    return Math.max(
      Math.abs(this.distanceMeters(.5, .5, geometry)),
      Math.abs(this.distanceMeters(.5, edge, geometry)),
      Math.abs(this.distanceMeters(edge, .5, geometry)),
      Math.abs(this.distanceMeters(edge, edge, geometry)),
    ) / SOUND_SPEED_METERS_PER_SECOND * this.delayScale;
  }

  private recordEmissions(parameters: DspParameters) {
    if (parameters.pressurePropagation !== 'historical') {
      this.emissions.clear();
      return;
    }
    const active = new Set<string>();
    for (const source of this.sources(parameters)) {
      if (source.kind !== 'oscillator') continue;
      const key = this.emissionKey(source);
      active.add(key);
      const entry = this.emissions.get(key) ?? {source, history: new PressureHistory()};
      entry.source = source;
      entry.stoppedAt = undefined;
      const {frequency, waveform, phase} = source.oscillator;
      entry.history.record(this.elapsed, frequency, this.sourceAmplitude(source), waveform, phase * Math.PI / 180, source.emittedHz, parameters.smoothOnset ? visualOnsetSeconds * PLANE_PLAYBACK_RATE : 0);
      this.emissions.set(key, entry);
    }
    const travel = Math.max(1, ...Array.from(this.emissions.values(), entry => this.propagationDelay(entry.source, parameters)));
    for (const [key, entry] of this.emissions) {
      if (!active.has(key)) {
        const {frequency, waveform, phase} = entry.source.oscillator;
        entry.stoppedAt ??= this.elapsed;
        entry.history.record(entry.stoppedAt, frequency, 0, waveform, phase * Math.PI / 180, entry.source.emittedHz);
        if (this.elapsed - entry.stoppedAt > this.propagationDelay(entry.source, parameters)) {
          this.emissions.delete(key);
          continue;
        }
      }
      entry.history.prune(this.elapsed - travel);
    }
  }

  private propagationSources(parameters: DspParameters) {
    const sources = this.sources(parameters);
    if (parameters.pressurePropagation === 'historical') {
      for (const entry of this.emissions.values()) {
        if (entry.stoppedAt !== undefined) sources.push(entry.source);
      }
    }
    return sources;
  }

  private historicalPressure(layer: PhysicalSource, sources: PhysicalSource[], time: number, combined: boolean) {
    // A linear source emits on both sides of its origin. PCM keeps the existing signed delay.
    const emissionTime = this.elapsed - Math.abs(this.elapsed - time) * this.delayScale;
    if (!combined) return this.historicalSourceAt(layer, time, emissionTime);
    if (layer.kind === 'oscillator' &&
        !this.emissions.get(this.emissionKey(layer))?.history.at(emissionTime)?.amplitude) return 0;
    let mixed = 0;
    for (const source of sources) mixed += this.historicalSourceAt(source, time, emissionTime);
    return mixed;
  }

  private historicalSourceAt(source: PhysicalSource, time: number, emissionTime: number) {
    if (source.kind === 'microphone') return this.sourceSignalAt(source, time);
    const emission = this.emissions.get(this.emissionKey(source))?.history.at(emissionTime);
    if (!emission?.amplitude) return 0;
    return emissionAmplitude(emission, emissionTime) * oscillatorPressure(emission.waveform, emission.frequency, emissionTime - emission.time - (source.alignmentOffset ?? 0), emission.phase);
  }

  private cachePressureTravel(states: {geometry: ReturnType<PlaneState['geometry']>}[]) {
    const size = this.size;
    const key = JSON.stringify([size,states.map(state => state.geometry)]);
    if (key !== this.pressureGeometryKey) {
      this.pressureGeometryKey = key;
      this.pressureTravel = states.map(({geometry}) => {
        const seconds = new Float64Array(size*size);
        let maximum = 0;
        for (let pixel=0;pixel<seconds.length;pixel++) {
          const x = pixel % size + .5, y = Math.floor(pixel / size) + .5;
          const travel = this.distanceMeters(x,y,geometry) / SOUND_SPEED_METERS_PER_SECOND;
          seconds[pixel] = travel;
          maximum = Math.max(maximum,Math.abs(travel));
        }
        return {seconds,maximum};
      });
    }
  }

  private indexPressureHistory(layer: number, history: PressureHistory, maximum: number, colorFor?: (hz: number) => number) {
    const elapsed = this.elapsed;
    const bucketCount = 2048;
    const step = maximum * this.delayScale / bucketCount || 1;
    // Keep the lookup storage across frames. Only the sampled emissions change.
    const {emissions, colors} = this.pressureHistoryBuckets[layer] ??= {
      emissions: new Array<ReturnType<PressureHistory['at']>>(bucketCount + 1),
      colors: new Uint32Array(bucketCount + 1),
    };
    for (let bucket = 0; bucket <= bucketCount; bucket++) {
      const emission = history.at(elapsed - bucket * step);
      emissions[bucket] = emission;
      if (emission && colorFor) colors[bucket] = colorFor(emission.emittedHz);
    }
    return {
      bucket(delay: number) { return Math.min(bucketCount - 1, Math.floor(delay / step)); },
      emissions,
      colors,
      at(bucket: number, delay: number, time: number) {
        const emission = emissions[bucket];
        // Use exact lookup near an emission transition or outside the sampled range.
        return emissions[Math.max(0, bucket - 1)] === emission &&
          emissions[bucket + 1] === emission && delay <= bucketCount * step
          ? emission : history.at(time);
      },
    };
  }

  private prepareDomainSamplers(
    states: {source:PhysicalSource; geometry:ReturnType<PlaneState['geometry']>; amplitude:number}[],
    historical: boolean,
    frequencyColor: boolean,
    currentColors: (number | undefined)[],
    staticColors: number[],
    scores: Float64Array,
    phases: Float64Array,
    colors: Uint32Array,
  ) {
    const elapsed = this.elapsed;
    const delayScale = this.delayScale;
    return states.map(({source,amplitude},index) => {
      const {seconds,maximum} = this.pressureTravel[index];
      const fallbackColor = currentColors[index] ?? staticColors[index];
      const write = (value:number,level:number,color:number,attack=1) => {
        const phase = level > 0 ? clamp(value/level,-1,1) : 0;
        scores[index] = level * (.7 + .3*Math.abs(phase));
        phases[index] = phase;
        colors[index] = onsetDomainColor(color,attack);
        return value;
      };
      if (source.kind === 'microphone') {
        const level = (source.history?.amplitude ?? 0)*source.influence;
        return (pixel:number) => {const time=elapsed-seconds[pixel],attack=source.history?.attackAt(time-elapsed)??0;return write(this.sourceSignalAt(source,time),level*attack,fallbackColor,attack);};
      }
      const {oscillator} = source;
      const alignment = source.alignmentOffset ?? 0;
      if (!historical) {
        const phase = oscillator.phase*Math.PI/180;
        return (pixel:number) => {
          const time = elapsed-seconds[pixel];
          const sampleTime = delayScale === 1 ? time : elapsed+(time-elapsed)*delayScale;
          const value = amplitude*oscillatorPressure(oscillator.waveform,oscillator.frequency,sampleTime-alignment,phase);
          return write(value,amplitude,fallbackColor,source.onsetGain??1);
        };
      }
      const history = this.emissions.get(this.emissionKey(source))?.history;
      if (!history) return () => write(0,0,fallbackColor);

      const colorByEmission = new Map<number, number>();
      const colorFor = (hz: number) => {
        let color = colorByEmission.get(hz);
        if (color === undefined) {
          color = emissionFrequencyColor(hz);
          colorByEmission.set(hz, color);
        }
        return color;
      };
      const historyIndex = this.indexPressureHistory(index, history, maximum, frequencyColor ? colorFor : undefined);
      return (pixel:number) => {
        const time = elapsed-seconds[pixel];
        const delay = Math.abs(elapsed-time)*delayScale;
        const bucket = historyIndex.bucket(delay);
        const emissionTime = elapsed - delay;
        const emission = historyIndex.at(bucket, delay, emissionTime);
        if (!emission) return write(0, 0, fallbackColor);
        const color = frequencyColor
          ? (emission === historyIndex.emissions[bucket] ? historyIndex.colors[bucket] : colorFor(emission.emittedHz))
          : fallbackColor;
        const level = emissionAmplitude(emission, emissionTime);
        if (!level) return write(0,0,color);
        const value = level*oscillatorPressure(emission.waveform,emission.frequency,
          emissionTime-emission.time-alignment,emission.phase);
        return write(value,level,color,onsetGain(emissionTime-emission.onsetTime,emission.onsetDuration));
      };
    });
  }

  private preparePressureSamplers(
    states: {source: PhysicalSource; geometry: ReturnType<PlaneState['geometry']>; amplitude: number}[],
    historical: boolean,
    combined: boolean,
    sampleMixedPressure: ((time: number) => number) | null,
    frequencyColor: boolean,
    staticColors: number[],
    currentFrequencyColors: (number | undefined)[],
    colors: Uint32Array | null,
    attacks?: Float32Array,
  ) {
    const elapsed = this.elapsed;
    const delayScale = this.delayScale;
    const maximumTravel = combined ? Math.max(0, ...this.pressureTravel.map(layer => layer.maximum)) : 0;
    type Emission = ReturnType<PressureHistory['at']> | undefined;
    const layers = states.map(({source, amplitude}, index) => {
      const {seconds, maximum} = this.pressureTravel[index];
      const history = historical && source.kind === 'oscillator'
        ? this.emissions.get(this.emissionKey(source))?.history : undefined;
      const alignment = source.kind === 'oscillator' ? source.alignmentOffset ?? 0 : 0;
      const currentPhase = source.kind === 'oscillator' ? source.oscillator.phase * Math.PI / 180 : 0;
      const historyIndex = history ? this.indexPressureHistory(index, history, combined ? maximumTravel : maximum) : undefined;
      const emissionAt = (delay: number, time: number): Emission =>
        historyIndex?.at(historyIndex.bucket(delay), delay, time);
      const sampleHistorical = (time: number, emissionTime: number, emission: Emission) => {
        if (source.kind === 'microphone') return this.sourceSignalAt(source, time);
        return emission?.amplitude ? emissionAmplitude(emission, emissionTime) * oscillatorPressure(emission.waveform,
          emission.frequency, emissionTime - emission.time - alignment, emission.phase) : 0;
      };
      const sampleCurrent = (time: number) => {
        if (source.kind === 'microphone') return this.sourceSignalAt(source, time);
        const sampleTime = delayScale === 1 ? time : elapsed + (time - elapsed) * delayScale;
        const {waveform, frequency} = source.oscillator;
        return amplitude * oscillatorPressure(waveform, frequency, sampleTime - alignment, currentPhase);
      };
      const attackAt = (time: number, emissionTime: number, emission: Emission) => {
        if (source.kind === 'microphone') return source.history?.attackAt(time-elapsed)??0;
        if (!historical) return amplitude>0 ? source.onsetGain??1 : 0;
        return emission?.amplitude ? onsetGain(emissionTime-emission.onsetTime,emission.onsetDuration) : 0;
      };
      return {source, seconds, emissionAt, sampleHistorical, sampleCurrent, attackAt};
    });

    const mixCurrent = sampleMixedPressure ?? ((time: number) => {
      let mixed = 0;
      for (const layer of layers) mixed += layer.sampleCurrent(time);
      return mixed;
    });

    const currentOscillatorAttack = attacks && !historical && combined
      ? Math.max(0,...layers.filter(layer=>layer.source.kind==='oscillator').map(layer=>layer.attackAt(elapsed,elapsed,undefined))) : 0;
    const currentMicLayers = attacks && !historical && combined ? layers.filter(layer=>layer.source.kind==='microphone') : [];
    return layers.map((layer, index) => {
      const fallbackColor = currentFrequencyColors[index] ?? staticColors[index];
      const colorCache = new Map<number, number>();
      let previousHz = NaN, previousColor = fallbackColor;
      const colorFor = (emission: Emission) => {
        if (!frequencyColor || !emission) return fallbackColor;
        const hz = emission.emittedHz;
        if (hz !== previousHz) {
          previousHz = hz;
          const cached = colorCache.get(hz);
          previousColor = cached ?? emissionFrequencyColor(hz);
          if (cached === undefined) colorCache.set(hz, previousColor);
        }
        return previousColor;
      };
      const write = colors ? (value: number, emission: Emission) => {
        colors[index] = colorFor(emission);
        return value;
      } : (value: number) => value;

      if (!historical) {
        if (colors) colors[index] = fallbackColor;
        const evaluate = combined ? mixCurrent : layer.sampleCurrent;
        return (pixel: number) => {
          const time = elapsed - layer.seconds[pixel];
          if (attacks) {
            let attack=0;
            if (combined) {attack=currentOscillatorAttack;for (const entry of currentMicLayers) attack=Math.max(attack,entry.attackAt(time,time,undefined));}
            else attack=layer.attackAt(time,time,undefined);
            attacks[index]=attack;
          }
          return evaluate(time);
        };
      }

      const oscillator = layer.source.kind === 'oscillator';
      return (pixel: number) => {
        const time = elapsed - layer.seconds[pixel];
        // Oscillator history propagates to both sides. Mic PCM keeps its signed delay.
        const delay = Math.abs(elapsed - time) * delayScale;
        const emissionTime = elapsed - delay;
        const emission = layer.emissionAt(delay, emissionTime);
        if (!combined) {
          const value = layer.sampleHistorical(time, emissionTime, emission);
          if(attacks) attacks[index]=layer.attackAt(time,emissionTime,emission);
          return write(value, emission);
        }
        if (oscillator && !emission?.amplitude) {if(attacks)attacks[index]=0;return write(0, emission);}
        let mixed = 0, attack=0;
        for (let other = 0; other < layers.length; other++) {
          const entry = layers[other];
          const emitted=other === index ? emission : entry.emissionAt(delay, emissionTime);
          mixed += entry.sampleHistorical(time, emissionTime, emitted);
          if(attacks) attack=Math.max(attack,entry.attackAt(time,emissionTime,emitted));
        }
        if(attacks)attacks[index]=attack;
        return write(mixed, emission);
      };
    });
  }

  private prepareMixedPressure(
    sources: PhysicalSource[],
    geometries: ReturnType<PlaneState['geometry']>[],
  ) {
    const buffered: PhysicalSource[] = [];
    const sharp: PhysicalSource[] = [];
    for (const source of sources) {
      if (source.kind === 'oscillator' && (source.oscillator.waveform === 'square' || source.oscillator.waveform === 'sawtooth')) {
        sharp.push(source);
      } else {
        buffered.push(source);
      }
    }

    // Sampling only pays off when multiple sources can share the buffer.
    if (buffered.length < 2) {
      return (time: number) => this.sumPressureSources(sources, time);
    }

    let earliest = Infinity;
    let latest = -Infinity;
    const edge = this.size - .5;
    for (const geometry of geometries) {
      const times = [
        [.5, .5], [.5, edge], [edge, .5], [edge, edge],
      ].map(([x, y]) => travelingWaveTime(this.elapsed, this.distanceMeters(x, y, geometry)));
      earliest = Math.min(earliest, ...times);
      latest = Math.max(latest, geometry.radial ? this.elapsed : Math.max(...times));
    }

    // Align the oversampled grid to microphone sample boundaries when a mic is present.
    const micRate = this.microphones.values().next().value?.rate ?? 48000;
    const rate = micRate * Math.ceil(384000 / micRate);
    const first = Math.floor((earliest - this.elapsed) * rate) - 1;
    const length = Math.ceil((latest - this.elapsed) * rate) - first + 2;
    if (this.mixedPressure.length < length) this.mixedPressure = new Float64Array(length);
    const values = this.mixedPressure;
    const start = this.elapsed + first / rate;
    for (let index = 0; index < length; index++) {
      values[index] = this.sumPressureSources(buffered, start + index / rate);
    }

    // Do not interpolate across the abrupt start or end of available mic history.
    const micEdges = Array.from(this.microphones.values()).flatMap(history => [
      this.elapsed+(history.oldest-history.playhead)/history.rate,
      this.elapsed+(history.write-1-history.playhead)/history.rate,
    ]);
    const step = 1 / rate;
    return (time: number) => {
      const position = (time - start) * rate;
      const left = Math.floor(position);
      if (left < 0 || left + 1 >= length ||
          micEdges.some(edge => Math.abs(time-edge) <= step)) {
        return this.sumPressureSources(sources, time);
      }
      const mixed = values[left] + (values[left + 1] - values[left]) * (position - left);
      return mixed + this.sumPressureSources(sharp, time);
    };
  }

  private sumPressureSources(sources: PhysicalSource[], time: number) {
    let mixed = 0;
    for (const source of sources) mixed += this.sourceSignalAt(source, time);
    return mixed;
  }

  private sourceAmplitude(source:PhysicalSource){return source.kind==='oscillator' ? .35*Math.pow(10,source.oscillator.levelDb/20)*(source.onsetGain??1) : Math.max(.006,source.history?.reference??.02);}
  private sourceSignalAt(source:PhysicalSource,time:number){if(source.kind==='oscillator')return this.sourceAmplitude(source)*oscillatorPressure(source.oscillator.waveform,source.oscillator.frequency,(this.delayScale===1?time:this.elapsed+(time-this.elapsed)*this.delayScale)-(source.alignmentOffset??0),source.oscillator.phase*Math.PI/180);return (source.history?.at(time-this.elapsed)??0)*source.influence;}
  private geometry(source:PhysicalSource,parameters:DspParameters){const radians=source.direction*Math.PI/180,dx=Math.cos(radians),dy=Math.sin(radians),corner=this.size*Math.SQRT2/2,origin=layerOrigin(source.index,source.count,parameters),sourceX=this.size/2+origin.x/570*this.size*(referenceFieldMeters/this.fieldMeters),sourceY=this.size/2+origin.y/570*this.size*(referenceFieldMeters/this.fieldMeters);return{dx,dy,corner,radial:parameters.waveGeometry==='radial',sourceX,sourceY};}
  private distanceMeters(x:number,y:number,geometry:ReturnType<PlaneState['geometry']>){if(!geometry.radial){const localX=(x-geometry.sourceX)/this.size,localY=(y-geometry.sourceY)/this.size;return (geometry.dx*localX+geometry.dy*localY+Math.SQRT2/2)*PLANE_SPATIAL_SCALE_METERS;}return Math.hypot(x-geometry.sourceX,y-geometry.sourceY)*PLANE_SPATIAL_SCALE_METERS/this.size;}
  private sourceColor(index:number,count:number,palette:string){if(palette==='mono')return[0,0,0];const anchors=palettes[palette]??palettes.spectral,position=count<=1?3.5:index/(count-1)*7,left=Math.min(6,Math.floor(position)),fraction=position-left,a=hexRgb(anchors[left]),b=hexRgb(anchors[left+1]);return a.map((value,channel)=>value+(b[channel]-value)*fraction);}
  private monochromeColor(source:PhysicalSource){const identity=source.kind==='oscillator'?(source.oscillator.sourceVoiceKey??source.oscillator.id):source.id,luminance=monochromeSourceLuminance(identity);return[luminance,luminance,luminance];}
}

export class WorkshopRenderer implements DspRendererContract {
  private parameters:DspParameters;
  private calibration: number | null = null;
  private frame:DspAnalysisFrame|null=null;
  private width=1;private height=1;private pixelRatio=1;
  private context:CanvasRenderingContext2D;
  private spectral=new SpectralState();
  private sourceSpectral=new Map<string,SpectralState>();
  private modeledSpectral = new Map<string, SpectralState>();
  private modeledPower = new Map<string, {key: string; values: Float64Array}>();
  private emptySpectrum=new Float32Array(DSP_BANDS);
  private plane=new PlaneState();
  private fftRaster=document.createElement('canvas');
  private fftImage:ImageData|null=null;
  private spectrumGeometryKey='';
  private spectrumGeometryLayers:SpectrumGeometryLayer[]=[];
  private spectrumGeometryBuilds=0;
  private historyRaster=document.createElement('canvas');
  private historyContext=this.historyRaster.getContext('2d',{alpha:false})!;
  private lastHistorySequence=-1;
  private dirty=true;
  private lastFrameArrival=0;
  private lastPressureDraw=0;
  private nextPressureFrame=0;
  private pressureRenderCount=0;
  private autoGpu=new AdaptivePlaneResolution(2160,720,1000/60,true);
  private autoDomains=new AdaptivePlaneResolution(2160,720,1000/60,true);
  private autoCpu=new AdaptivePlaneResolution(720,360,1000/60,false);
  private queryResolution=typeof window!=='undefined'?validatePlaneResolution(Number(new URLSearchParams(window.location.search).get('resolution'))):0;

  constructor(private canvas:HTMLCanvasElement,parameters:DspParameters,private presentation=false){this.parameters=parameters;this.context=canvas.getContext('2d',{alpha:false})!;}
  setParameters(parameters:DspParameters){
    this.waveformInvalidated = true;
    if (parameters.analysis !== this.parameters.analysis) this.sourceSpectral.clear();
    if (parameters.spectrumSource !== this.parameters.spectrumSource ||
        parameters.analysis !== this.parameters.analysis ||
        parameters.layerSource !== this.parameters.layerSource ||
        parameters.microphone.enabled !== this.parameters.microphone.enabled) {
      this.modeledSpectral.clear();
    }
    this.parameters=parameters;
    this.dirty=true;
  }
  pushFrame(frame: DspAnalysisFrame) {
    this.frame = frame;
    this.lastFrameArrival=performance.now();
    this.spectral.update(frame, this.parameters);
    const sourceBands = this.parameters.analysis === 'cwt' ? frame.sourceCwtBandsDb : frame.sourceFftBandsDb;
    const active = new Set(Object.keys(sourceBands ?? {}));
    for (const [key, values] of Object.entries(sourceBands ?? {})) {
      let state = this.sourceSpectral.get(key);
      if (!state) {
        state = new SpectralState();
        this.sourceSpectral.set(key, state);
      }
      state.updateValues(frame.sequence, frame.timestamp, values, this.parameters);
    }
    for (const key of this.sourceSpectral.keys()) if (!active.has(key)) this.sourceSpectral.delete(key);
    this.canvas.dataset.spectrumSourceAnalyzers = [...active].sort().join(',');
    this.plane.push(frame, this.parameters);
    this.dirty = true;
  }
  setPressureCalibration(cssPixelsPerMeter: number | null) {
    this.calibration = cssPixelsPerMeter;
    this.waveformInvalidated = true;
    this.dirty = true;
  }
  resize(width:number,height:number,pixelRatio:number){const nextWidth=Math.max(1,width),nextHeight=Math.max(1,height),nextRatio=Math.max(1,pixelRatio),logicalChanged=nextWidth!==this.width||nextHeight!==this.height||nextRatio!==this.pixelRatio;this.width=nextWidth;this.height=nextHeight;this.pixelRatio=nextRatio;if(logicalChanged){this.dirty=true;this.waveformInvalidated=true;}if(this.canvas.width!==Math.round(nextWidth*nextRatio)||this.canvas.height!==Math.round(nextHeight*nextRatio)){this.canvas.width=Math.round(nextWidth*nextRatio);this.canvas.height=Math.round(nextHeight*nextRatio);this.context.setTransform(nextRatio,0,0,nextRatio,0,0);this.dirty=true;}}
  private waveformOrigin: {now: number; time: number} | undefined;
  private readonly skipPressureField =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('pressureWaveformOnly') === '1';
  private readonly waveformExperiment=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('waveform'):null;
  private lastWaveformDraw=0;
  private waveformDrawCount=0;
  private waveformTick = -1;
  private waveformPeriod = 0;
  private waveformInvalidated = true;

  render(now: number) {
    if (!Number.isFinite(now)) return;
    const p = this.parameters;
    const waveformHeight = this.waveformHeight();
    const interval = p.waveformInterval;
    if (waveformHeight && (!this.waveformOrigin || interval !== this.waveformPeriod)) {
      this.waveformOrigin = {now, time: this.plane.time};
      this.waveformTick = -1;
      this.waveformPeriod = interval;
    }
    const origin = waveformHeight ? this.waveformOrigin : undefined;
    if (!origin) this.waveformOrigin = undefined;
    const tick = origin ? Math.floor((now - origin.now) / interval) : -1;
    const plane = p.mode === 'pressure';
    const animatedPressure=plane&&this.plane.canGpu(p)&&!!this.frame;
    const due=animatedPressure&&now+.5>=this.nextPressureFrame;
    if(due)this.nextPressureFrame=nextFrameDeadline(now,this.nextPressureFrame);
    if(!animatedPressure)this.nextPressureFrame=0;
    const refreshField=this.dirty||due;
    // Keep the saved interval as the reference. Display mode samples the same
    // simulation time as the field; freeze mode retains the strip's layout.
    const displayWaveform=this.waveformExperiment==='display'||(this.waveformExperiment!=='freeze'&&interval<=1000/60);
    const frozenWaveform=this.waveformExperiment==='freeze';
    const refreshWaveform=!!origin&&(this.waveformInvalidated||(!frozenWaveform&&(displayWaveform?(animatedPressure?refreshField:true):tick!==this.waveformTick)));
    if (!refreshField && !refreshWaveform) return;
    this.dirty = false;
    this.waveformInvalidated = false;
    this.waveformTick = tick;
    const sampleTime = origin ? origin.time+(displayWaveform?now-origin.now:tick*interval)/1000*PLANE_PLAYBACK_RATE : this.plane.time;
    this.canvas.dataset.waveformMode=frozenWaveform?'freeze':displayWaveform?'display':'interval';
    const size = this.rasterSize(waveformHeight);
    const sources = visualSources(p);
    this.canvas.dataset.layerDirections=sources.map((source,index)=>layerDirectionDegrees(source.direction,index,sources.length,p)).join(',');this.canvas.dataset.layerOrigins=sources.map((_,index)=>{const origin=layerOrigin(index,sources.length,p);return`${origin.x.toFixed(2)}:${origin.y.toFixed(2)}`}).join(',');
    if (refreshField) {
      this.context.fillStyle='#050919';
      this.context.fillRect(0,waveformHeight,this.width,this.height-waveformHeight);
    }
    const drawPressureField = plane && refreshField && !this.skipPressureField;
    if (drawPressureField) {
      const fieldTime = animatedPressure
        ? origin ? origin.time+(now-origin.now)/1000*PLANE_PLAYBACK_RATE
          : this.plane.time+Math.max(0,Math.min(100,now-this.lastFrameArrival))/1000*PLANE_PLAYBACK_RATE
        : origin&&!refreshWaveform ? origin.time+(now-origin.now)/1000*PLANE_PLAYBACK_RATE : sampleTime;
      const started=performance.now();
      const inlineSlice=refreshWaveform&&!animatedPressure;
      const gpuAttempt=this.plane.canGpu(p);
      const adaptive=!(p.rasterResolution||this.queryResolution);
      const gpuAuto=p.pressureComposition==='domains'?this.autoDomains:this.autoGpu;
      this.renderPressure(p, size, waveformHeight, fieldTime, false, inlineSlice);
      this.canvas.dataset.pressureFieldMs=(performance.now()-started).toFixed(2);
      if(inlineSlice)this.recordWaveform(now,performance.now()-started);
      if(refreshWaveform&&animatedPressure)this.drawWaveform(p,size,waveformHeight,sampleTime,now);
      if(this.canvas.dataset.planeBackend!==this.plane.backend)this.canvas.dataset.planeBackend=this.plane.backend;
      this.canvas.dataset.pressureComposition=p.pressureComposition;
      this.canvas.dataset.planeGeometryBackend=this.plane.backend==='webgl'?'shader':'cpu';
      this.canvas.dataset.planeDomainBackend=p.pressureComposition==='domains'?(this.plane.backend==='webgl'?'webgl-three-pass':'cpu'):'none';
      this.canvas.dataset.planeRetainedLayers=String(this.plane.layerCount);
      this.canvas.dataset.retainedSourceKeys=this.plane.sourceKeys;
      this.canvas.dataset.planeGpuError=this.plane.gpuError;
      const actualRaster=`${this.plane.actualRaster}x${this.plane.actualRaster}`;if(this.canvas.dataset.internalRaster!==actualRaster)this.canvas.dataset.internalRaster=actualRaster;
      this.canvas.dataset.planeRangeScope=this.plane.backend==='webgl'?'sampled':'full';
      const renderMs=performance.now()-started;
      this.canvas.dataset.renderMs=renderMs.toFixed(2);
      if(adaptive&&!document.hidden){
        if(gpuAttempt&&this.plane.backend==='cpu'&&this.plane.gpuError&&gpuAuto.reject(now))this.plane.retryAutoGpu(p);
        else (this.plane.backend==='webgl'?gpuAuto:this.autoCpu).observe(this.plane.actualRaster,now,renderMs,this.lastPressureDraw?now-this.lastPressureDraw:0);
      }
      this.canvas.dataset.presentationFrameIntervalMs=this.lastPressureDraw?(now-this.lastPressureDraw).toFixed(2):'0';
      this.lastPressureDraw=now;this.canvas.dataset.renderCount=String(++this.pressureRenderCount);
      const diagnostics = this.plane.diagnostics();
      delete this.canvas.dataset.planeOverlays;
      this.canvas.dataset.planePressureRange = diagnostics.range.join(',');
      this.canvas.dataset.smoothOnset = String(p.smoothOnset);
      this.canvas.dataset.planeMicrophoneLagSamples = String(diagnostics.microphoneLagSamples);
    } else if (!plane && refreshField) {
      if (p.mode === 'timeFrequency') this.renderHistory(size, waveformHeight);
      else this.renderSpectrum(size, waveformHeight);
    }
    if (refreshWaveform && !drawPressureField) {
      this.drawWaveform(p,size,waveformHeight,sampleTime,now);
    }
    if (!origin) {
      delete this.canvas.dataset.waveformSources;
      delete this.canvas.dataset.waveformWindow;
    }
  }
  destroy(){this.plane.destroy();this.fftRaster.width=this.fftRaster.height=this.historyRaster.width=this.historyRaster.height=0;}

  private recordWaveform(now:number,ms:number){
    this.canvas.dataset.waveformMs=ms.toFixed(2);
    this.canvas.dataset.waveformFrameIntervalMs=this.lastWaveformDraw?(now-this.lastWaveformDraw).toFixed(2):'0';
    this.lastWaveformDraw=now;
    this.canvas.dataset.waveformCount=String(++this.waveformDrawCount);
  }

  private drawWaveform(parameters:DspParameters,size:number,height:number,time:number,now:number){
    const started=performance.now();
    this.renderPressure(parameters,size,height,time,true,true);
    this.recordWaveform(now,performance.now()-started);
  }

  private renderPressure(parameters: DspParameters, size: number, waveformHeight: number, time: number, sliceOnly: boolean, refreshSlice: boolean) {
    const calibration = parameters.pressureScale === 'calibrated' ? this.calibration : null;
    if (!calibration) {
      this.plane.resize(size, parameters.pressureScale === 'reference' ? parameters.pressureFieldWidth : referenceFieldMeters);
      const field = !sliceOnly || refreshSlice ? this.plane.renderAt(parameters, time, sliceOnly, waveformHeight ? parameters.waveformAlignment : '',refreshSlice) : null;
      const side = Math.min(this.width, this.height - waveformHeight);
      if (!sliceOnly && field) this.drawContained(field, waveformHeight);
      const fieldWidth = parameters.pressureScale === 'reference' ? parameters.pressureFieldWidth : referenceFieldMeters;
      if (refreshSlice) this.renderPressureSlice(waveformHeight, (this.width - side) / 2, side, 0, this.plane.pressureSlice.length, fieldWidth);
      return;
    }

    // Render a square large enough to cover the viewport, then crop without stretching.
    const height = Math.max(1, this.height - waveformHeight);
    const side = Math.max(this.width, height);
    const raster=parameters.mode==='pressure'?size:parameters.rasterResolution?cpuPlaneResolution(parameters.rasterResolution):Math.max(2,Math.round(Math.min(side*this.pixelRatio,360)));
    if(this.canvas.dataset.internalRaster!==`${raster}x${raster}`)this.canvas.dataset.internalRaster=`${raster}x${raster}`;
    this.plane.resize(raster, side / calibration);
    const field = !sliceOnly || refreshSlice ? this.plane.renderAt(parameters, time, sliceOnly, waveformHeight ? parameters.waveformAlignment : '',refreshSlice) : null;
    const actual=sliceOnly?this.plane.pressureSlice.length:field?.width??raster;
    const cropWidth = this.width / side * actual;
    const cropHeight = height / side * actual;
    if (!sliceOnly && field) {
      this.context.imageSmoothingEnabled = true;
      this.context.imageSmoothingQuality = 'high';
      this.context.drawImage(field, (actual-cropWidth)/2, (actual-cropHeight)/2, cropWidth, cropHeight,
        0, waveformHeight, this.width, height);
      this.canvas.dataset.visualBounds = [0,waveformHeight,this.width,height].map(value=>value.toFixed(2)).join(',');
    }
    if (refreshSlice) this.renderPressureSlice(waveformHeight, 0, this.width, (actual - cropWidth) / 2, cropWidth, this.width / calibration);
  }

  private renderPressureSlice(height: number, left: number, width: number, sourceLeft: number, sourceWidth: number, meters: number) {
    if (height <= 0 || width <= 0) return;
    const ctx = this.context;
    const samples = this.plane.pressureSlice;
    const middle = height / 2;
    let peak = .12;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    for (const {values} of this.plane.pressureLayerSlices) {
      for (const sample of values) peak = Math.max(peak, Math.abs(sample));
    }

    ctx.save();
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, this.width, height);
    ctx.beginPath();
    ctx.rect(left, 0, width, height);
    ctx.clip();
    ctx.strokeStyle = 'rgba(40,48,58,.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, middle);
    ctx.lineTo(left + width, middle);
    ctx.stroke();

    const drawTrace = (values: Float32Array | Float64Array, color: string, lineWidth: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let index = 0; index < values.length; index++) {
        const x = left + (index + .5 - sourceLeft) * width / sourceWidth;
        const y = middle - values[index] / peak * height * .28;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    ctx.lineJoin = 'round';
    for (const {values, color} of this.plane.pressureLayerSlices) drawTrace(values, color, 1);
    drawTrace(samples, '#111820', 1.5);
    ctx.restore();

    ctx.save();
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#38414b';
    this.canvas.dataset.waveformSources = String(this.plane.pressureLayerSlices.length);
    ctx.fillText('Pressure cross-section', 8, 13);
    ctx.textAlign = 'right';
    const distance = Number(meters.toFixed(2));
    this.canvas.dataset.waveformWindow = `${distance}m`;
    ctx.fillText(`${distance} m`, this.width - 8, height - 7);
    ctx.restore();
  }

  private renderSpectrum(size:number,waveformHeight:number){const p=this.parameters,channels=this.spectral.allValues(p);if(!this.fftImage||this.fftImage.width!==size)this.fftImage=new ImageData(size,size);const data=this.fftImage.data,visible=visualSources(p),layers=this.spectrumGeometry(size,p,visible),layerValues=p.spectrumSource==='modeled'?this.modeledLayerValues(layers.length):p.layerSource==='separate'?visible.map(source=>this.sourceSpectral.get(source.id)?.allValues(p)[source.band]??this.emptySpectrum):layers.map(()=>channels.raw),samples=new Float32Array(layers.length);
    const lastBand = p.spectrumDisplayBands - 1;
    const displayed = new Map<Float32Array, Float32Array>();
    const displayValues = p.spectrumDisplayBands === DSP_BANDS ? layerValues : layerValues.map(values => {
      const existing = displayed.get(values);
      if (existing) return existing;
      const resampled = resampleSpectrumDisplay(values, p.spectrumDisplayBands);
      displayed.set(values, resampled);
      return resampled;
    });
    for(let pixel=0;pixel<size*size;pixel++){for(let layerIndex=0;layerIndex<layers.length;layerIndex++){const layer=layers[layerIndex],position=layer.positions[pixel],left=Math.floor(position),right=Math.min(lastBand,left+1),values=displayValues[layerIndex];samples[layerIndex]=clamp(values[left]+(values[right]-values[left])*(position-left));}const combined=combineSpectrumIntensities(samples,p.amplitudeBlend,p.blendAmount,p.excludeQuietSpectrumValues),color=colorAt(spectralStops,p.background+(1-p.background)*combined),offset=4*pixel;data[offset]=color[0];data[offset+1]=color[1];data[offset+2]=color[2];data[offset+3]=255;}
    if(this.fftRaster.width!==size)this.fftRaster.width=size;if(this.fftRaster.height!==size)this.fftRaster.height=size;const rasterContext=this.fftRaster.getContext('2d',{alpha:false})!;rasterContext.putImageData(this.fftImage,0,0);
    if(p.harmonicMarkers&&p.waveGeometry==='linear'&&layers.length===1&&(visible[0]?.frequency??0)>0){const layer=layers[0],fundamental=visible[0].frequency,range=layer.channel==='low'?[DSP_MIN_HZ,350]:layer.channel==='mid'?[350,1500]:layer.channel==='high'?[1500,DSP_MAX_HZ]:[DSP_MIN_HZ,DSP_MAX_HZ],extent=.5*(Math.abs(layer.cos)+Math.abs(layer.sin)),vx=-layer.sin,vy=layer.cos;rasterContext.save();rasterContext.strokeStyle='rgba(255,231,139,.55)';rasterContext.fillStyle='rgba(255,231,139,.85)';rasterContext.font='10px monospace';for(let harmonic=1;harmonic*fundamental<=range[1]&&harmonic<=100;harmonic++){const frequency=harmonic*fundamental;if(frequency<range[0])continue;const u=p.frequencyAxis==='linear'?(frequency-range[0])/(range[1]-range[0]):Math.log(frequency/range[0])/Math.log(range[1]/range[0]),projected=(2*u-1)*extent,cx=layer.x+layer.cos*projected,cy=layer.y+layer.sin*projected;rasterContext.beginPath();rasterContext.moveTo(size*(.5+cx-vx*2),size*(.5+cy-vy*2));rasterContext.lineTo(size*(.5+cx+vx*2),size*(.5+cy+vy*2));rasterContext.stroke();if(harmonic<=12)rasterContext.fillText(String(harmonic),size*(.5+cx)+4,size*(.5+cy)+10);}rasterContext.restore();}
    this.drawContained(this.fftRaster,waveformHeight);
  }

  private modeledLayerValues(layerCount: number) {
    const p = this.parameters;
    const frame = this.frame;
    if (!frame) return Array.from({length: layerCount}, () => this.emptySpectrum);
    const oscillators = p.oscillators.filter(source => source.playing && source.source !== 'mic');
    const active = new Set(oscillators.map(source => source.id));
    for (const id of this.modeledPower.keys()) if (!active.has(id)) this.modeledPower.delete(id);

    const powers = oscillators.map(source => {
      const key = [source.frequency, source.waveform, source.levelDb, source.cutoff, p.analysis, p.cwtCycles, frame.sampleRate].join(':');
      let cached = this.modeledPower.get(source.id);
      if (!cached || cached.key !== key) {
        cached = {key, values: modelOscillatorPower(source, p.analysis, p.cwtCycles, frame.sampleRate)};
        this.modeledPower.set(source.id, cached);
      }
      return cached.values;
    });
    const visible = visualSources(p);
    const measured = p.analysis === 'cwt' ? frame.sourceCwtBandsDb : frame.sourceFftBandsDb;
    const microphones = visible.filter(source => source.mic).flatMap(source => measured?.[source.id] ?? []);
    const states = this.modeledSpectral;
    const update = (id: string, values: Float32Array, band: BandFilter) => {
      let state = states.get(id);
      if (!state) {
        state = new SpectralState();
        states.set(id, state);
      }
      state.updateValues(frame.sequence, frame.timestamp, values, p);
      return state.values(band, p);
    };

    if (p.layerSource === 'combined') {
      const db = Float32Array.from(this.emptySpectrum, (_, index) => {
        let power = 0;
        for (const mic of microphones) power += Math.pow(10,mic[index]/10);
        for (const source of powers) power += source[index];
        return spectrumPowerToDb(power);
      });
      const mix = update('mix', db, 'raw');
      return Array.from({length: layerCount}, () => mix);
    }

    const modeled = new Map(oscillators.map((source,index) => [source.id,powers[index]]));
    return visible.map(source => {
      const power = modeled.get(source.id);
      const db = source.mic ? measured?.[source.id] : power && Float32Array.from(power,spectrumPowerToDb);
      return db ? update((source.mic?'mic:':'oscillator:')+source.id,db,source.band) : this.emptySpectrum;
    });
  }

  private spectrumGeometry(size:number,p:DspParameters,visible:ReturnType<typeof visualSources>){const identities=visible.map(source=>`${source.direction}:${source.band}`).join('|'),key=[size,p.spectrumDisplayBands,p.waveGeometry,p.radialExtent,p.frequencyAxis,p.layerSource,p.layerLayout,p.layerRotation,p.layoutRadius,p.xSpacing,p.ySpacing,p.angleStep,p.angleOffset,identities].join(':');if(key===this.spectrumGeometryKey)return this.spectrumGeometryLayers;this.spectrumGeometryKey=key;this.spectrumGeometryBuilds++;this.canvas.dataset.spectrumGeometryBuilds=String(this.spectrumGeometryBuilds);this.spectrumGeometryLayers=visible.map((source,index)=>{const angle=layerDirectionDegrees(source.direction,index,visible.length,p)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle),origin=layerOrigin(index,visible.length,p),x=origin.x/570,y=origin.y/570,channel=p.layerSource==='combined'?'raw':source.band,positions=new Float32Array(size*size),range=channel==='low'?[DSP_MIN_HZ,350]:channel==='mid'?[350,1500]:channel==='high'?[1500,DSP_MAX_HZ]:[DSP_MIN_HZ,DSP_MAX_HZ];for(let pixel=0;pixel<positions.length;pixel++){const px=pixel%size,py=Math.floor(pixel/size),cx=(px+.5)/size-.5,cy=(py+.5)/size-.5;let u;if(p.waveGeometry==='radial')u=clamp(Math.hypot(cx-x,cy-y)/(p.radialExtent/570));else{const projected=(cx-x)*cos+(cy-y)*sin,extent=.5*(Math.abs(cos)+Math.abs(sin));u=clamp((projected+extent)/(2*extent));}const frequency=p.frequencyAxis==='linear'?range[0]+(range[1]-range[0])*u:range[0]*Math.pow(range[1]/range[0],u);positions[pixel]=clamp(Math.log(frequency/DSP_MIN_HZ)/Math.log(DSP_MAX_HZ/DSP_MIN_HZ),0,1)*(p.spectrumDisplayBands-1);}return{angle,cos,sin,x,y,channel,positions};});return this.spectrumGeometryLayers;}

  private renderHistory(size:number,waveformHeight:number){if(this.historyRaster.width!==size||this.historyRaster.height!==size){this.historyRaster.width=size;this.historyRaster.height=size;this.historyContext=this.historyRaster.getContext('2d',{alpha:false})!;this.historyContext.fillStyle='#050919';this.historyContext.fillRect(0,0,size,size);this.lastHistorySequence=-1;}const frame=this.frame;if(frame&&frame.sequence!==this.lastHistorySequence){this.lastHistorySequence=frame.sequence;this.historyContext.drawImage(this.historyRaster,1,0,size-1,size,0,0,size-1,size);const values=this.spectral.values('raw',this.parameters),column=this.historyContext.createImageData(1,size);for(let y=0;y<size;y++){const u=1-y/(size-1),frequency=this.parameters.frequencyAxis==='linear'?DSP_MIN_HZ+(DSP_MAX_HZ-DSP_MIN_HZ)*u:DSP_MIN_HZ*Math.pow(DSP_MAX_HZ/DSP_MIN_HZ,u),position=clamp(Math.log(frequency/DSP_MIN_HZ)/Math.log(DSP_MAX_HZ/DSP_MIN_HZ),0,1)*(DSP_BANDS-1),left=Math.floor(position),right=Math.min(DSP_BANDS-1,left+1),value=values[left]+(values[right]-values[left])*(position-left),color=colorAt(spectralStops,value),offset=4*y;column.data[offset]=color[0];column.data[offset+1]=color[1];column.data[offset+2]=color[2];column.data[offset+3]=255;}this.historyContext.putImageData(column,size-1,0);}this.drawContained(this.historyRaster,waveformHeight);}

  private waveformHeight(){return (this.presentation ? this.parameters.waveformInPresentation : this.parameters.waveformInSketch) && this.frame?.waveform.length ? Math.max(58,Math.min(86,this.height*.14)) : 0;}
  private rasterSize(waveformHeight: number) {
    const height=Math.max(1,this.height-waveformHeight),side=Math.min(this.width,height);
    let size=Math.max(2,Math.round(Math.min(side*this.pixelRatio,480)));
    if(this.parameters.mode==='pressure'){
      const p=this.parameters, fixed=p.rasterResolution||this.queryResolution;
      this.canvas.dataset.resolutionMode=fixed?'fixed':'auto';
      const gpu=this.plane.canGpu(p),controller=gpu?(p.pressureComposition==='domains'?this.autoDomains:this.autoGpu):this.autoCpu;
      if(fixed){
        if(this.autoGpu.resolution)this.autoGpu.reset();if(this.autoDomains.resolution)this.autoDomains.reset();if(this.autoCpu.resolution)this.autoCpu.reset();
        size=gpu?fixed:cpuPlaneResolution(fixed);
      }else {
        const calibrated=p.pressureScale==='calibrated'&&this.calibration;
        size=controller.select((calibrated?Math.max(this.width,height):side)*this.pixelRatio,performance.now());
      }
    }
    if(this.canvas.dataset.internalRaster!==`${size}x${size}`)this.canvas.dataset.internalRaster=`${size}x${size}`;
    return size;
  }
  private drawContained(source:HTMLCanvasElement,waveformHeight:number){const availableHeight=this.height-waveformHeight,side=Math.min(this.width,availableHeight),x=(this.width-side)/2,y=waveformHeight+(availableHeight-side)/2;this.context.imageSmoothingEnabled=true;this.context.imageSmoothingQuality='high';this.context.drawImage(source,x,y,side,side);this.canvas.dataset.visualBounds=[x,y,side,side].map(value=>value.toFixed(2)).join(',');return {x,y,side};}

}
