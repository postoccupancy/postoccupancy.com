import { pressureClockRate, pressureVisualFrequency, referenceFieldMeters, soundSpeedMetersPerSecond } from './pressure-motion';
import { PressureHistory } from './pressure-history';
import { modelOscillatorPower, spectrumPowerToDb } from './modeled-spectrum';
import { relativeSpectrum } from '../relative-spectrum';
import type { BandFilter, DspOscillator, DspParameters } from './course';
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
export function visualSources(parameters:DspParameters){const sources=parameters.oscillators.filter(item=>item.playing).map(item=>({direction:item.direction,phase:item.phase,band:item.band,frequency:item.frequency}));if(parameters.microphone.enabled)sources.push({direction:parameters.microphone.direction,phase:0,band:'raw' as const,frequency:0});return sources;}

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
type PhysicalSource=({kind:'oscillator';oscillator:DspOscillator}|{kind:'microphone'})&{direction:number;index:number;count:number};

export function layerDirectionDegrees(sourceDirection:number,index:number,count:number,parameters:Pick<DspParameters,'layerLayout'|'layerRotation'|'angleStep'|'angleOffset'>){if(parameters.layerLayout==='line')return sourceDirection+parameters.angleOffset;const direction=parameters.layerRotation==='even'?index*360/Math.max(1,count):parameters.layerRotation==='fixed'?index*parameters.angleStep:0;return direction+parameters.angleOffset;}
export function layerOrigin(index:number,count:number,parameters:Pick<DspParameters,'layerLayout'|'layoutRadius'|'xSpacing'|'ySpacing'|'layerRotation'|'angleStep'|'angleOffset'>){if(parameters.layerLayout==='circle'){const angle=layerDirectionDegrees(0,index,count,parameters)*Math.PI/180;return{x:parameters.layoutRadius*Math.cos(angle),y:parameters.layoutRadius*Math.sin(angle)};}const offset=index-(count-1)/2;return{x:offset*parameters.xSpacing,y:offset*parameters.ySpacing};}

export function physicalWavelength(frequency:number,soundSpeed=SOUND_SPEED_METERS_PER_SECOND){return soundSpeed/frequency;}
export function oscillatorPressure(waveform:OscillatorType,frequency:number,time:number,phaseRadians=0){const angle=2*Math.PI*frequency*time+phaseRadians;if(waveform==='square')return Math.sin(angle)>=0?1:-1;if(waveform==='sawtooth'){const cycle=angle/(2*Math.PI);return 2*(cycle-Math.floor(cycle+.5));}if(waveform==='triangle')return 2/Math.PI*Math.asin(Math.sin(angle));return Math.sin(angle);}
export function travelingWaveTime(elapsed:number,distanceMeters:number,soundSpeed=SOUND_SPEED_METERS_PER_SECOND){return elapsed-distanceMeters/soundSpeed;}
export function directionalDistanceMeters(x:number,y:number,directionDegrees:number,spatialScale:number){const radians=directionDegrees*Math.PI/180;return(Math.cos(radians)*x+Math.sin(radians)*y+Math.SQRT2/2)*spatialScale;}
export function virtualListenerDistanceMeters(directionDegrees:number){return directionalDistanceMeters(VIRTUAL_LISTENER.x,VIRTUAL_LISTENER.y,directionDegrees,PLANE_SPATIAL_SCALE_METERS);}
export function modeledOscillatorPressureAtListener(source:DspOscillator,time:number,angleOffset=0){const delay=virtualListenerDistanceMeters(source.direction+angleOffset)/SOUND_SPEED_METERS_PER_SECOND,level=.35*Math.pow(10,source.levelDb/20);return level*oscillatorPressure(source.waveform,source.frequency,time-delay,source.phase*Math.PI/180);}
function oscillatorTriggerTime(source: DspOscillator, latestStart: number) {
  const delay = virtualListenerDistanceMeters(source.direction) / SOUND_SPEED_METERS_PER_SECOND;
  const zeroPhaseTime = delay - source.phase / (360 * source.frequency);
  const cycles = (latestStart - zeroPhaseTime) * source.frequency;
  return zeroPhaseTime + Math.floor(cycles) / source.frequency;
}

function microphoneTriggerSample(input: Float32Array, latestStart: number, sampleRate: number) {
  const first = Math.max(1, Math.floor(latestStart - sampleRate * .1));
  let crossing: number | undefined;
  let latest: number | undefined;
  let period: number | undefined;
  let consistentPeriods = 0;
  for (let index = Math.floor(latestStart); index >= first; index--) {
    const left = input[index - 1], right = input[index];
    if (left >= 0 || right < 0) continue;
    const next = index - 1 - left / (right - left);
    if (crossing === undefined) {
      latest = crossing = next;
      continue;
    }
    const interval = crossing - next;
    if (interval < sampleRate / 12000) continue;
    if (interval > sampleRate / 30) break;
    if (period === undefined || Math.abs(interval - period) <= period * .05) {
      period = interval;
      if (++consistentPeriods === 3) {
        // Random crossings can have similar spacing. Check that the cycles also have similar shapes.
        const lag = Math.round(period);
        let dot = 0, energy = 0, delayedEnergy = 0;
        for (let i = Math.ceil(next) + lag; i < Math.floor(crossing + 2 * period); i++) {
          const sample = input[i], delayed = input[i - lag];
          dot += sample * delayed;
          energy += sample * sample;
          delayedEnergy += delayed * delayed;
        }
        if (dot > .9 * Math.sqrt(energy * delayedEnergy)) return latest;
        consistentPeriods = 0;
      }
    } else {
      latest = crossing;
      period = interval;
      consistentPeriods = 1;
    }
    crossing = next;
  }
  return undefined;
}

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
  return parameters.pressurePitchMapping === 'proportional' && parameters.pressureSpacing === 100 &&
    parameters.pressureSpeed === 1 && parameters.pressureScale === 'reference' &&
    parameters.pressureFieldWidth === referenceFieldMeters;
}

class PlaneState {
  private fieldMeters = referenceFieldMeters;
  pressureSlice = new Float64Array(0);
  pressureLayerSlices: {values: Float32Array; color: string}[] = [];
  private motionKey = '';
  private delayScale = 1;
  private emissions = new Map<string, {source: OscillatorSource; history: PressureHistory; stoppedAt?: number}>();
  private size=540;
  private elapsed=0;
  private previous=0;
  private pulseEnvelope=0;
  private imageData:ImageData|null=null;
  private canvas=document.createElement('canvas');
  private context:CanvasRenderingContext2D;
  private mixedPressure = new Float64Array(0);
  private microphoneHistory=new Float32Array(48000*8);
  private microphoneWrite=0;
  private microphoneOldest=0;
  private microphonePlayhead=0;
  private microphoneRate=48000;
  private microphoneReference=.02;
  private compositeRange:[number,number]=[0,0];

  constructor(){this.canvas.width=this.size;this.canvas.height=this.size;this.context=this.canvas.getContext('2d',{alpha:false})!;}
  resize(size:number, fieldMeters=referenceFieldMeters){this.fieldMeters=fieldMeters;if(size===this.size)return;this.size=size;this.canvas.width=size;this.canvas.height=size;this.context=this.canvas.getContext('2d',{alpha:false})!;this.imageData=null;}

  push(frame:DspAnalysisFrame,parameters:DspParameters){const seconds=this.previous?Math.max(0,(frame.timestamp-this.previous)/1000):.05;const dt=Math.min(.1,Math.max(.001,seconds));this.previous=frame.timestamp;this.elapsed+=(usesDefaultPressureMotion(parameters)?dt:seconds)*PLANE_PLAYBACK_RATE;this.updateMotion(parameters);this.recordEmissions(parameters);const target=clamp(frame.rms/.075),tau=target>this.pulseEnvelope?.045:.3;this.pulseEnvelope+=(target-this.pulseEnvelope)*(1-Math.exp(-dt/tau));if(!parameters.microphone.enabled){this.microphoneWrite=this.microphoneOldest=this.microphonePlayhead=0;this.microphoneReference=.02;return;}const microphone=frame.microphoneSamples;if(microphone?.length){if(frame.sampleRate!==this.microphoneRate){this.microphoneRate=frame.sampleRate;this.microphoneHistory=new Float32Array(Math.round(frame.sampleRate*8));this.microphoneWrite=this.microphoneOldest=this.microphonePlayhead=0;}let energy=0,peak=0;for(const sample of microphone){energy+=sample*sample;peak=Math.max(peak,Math.abs(sample));this.microphoneHistory[this.microphoneWrite%this.microphoneHistory.length]=sample;this.microphoneWrite++;if(this.microphoneWrite-this.microphoneOldest>this.microphoneHistory.length)this.microphoneOldest++;}const rms=Math.sqrt(energy/microphone.length),level=Math.max(rms*2.5,peak*.35),silent=level<.0015,envelopeTarget=silent?.02:Math.max(.006,level),envelopeTau=silent?.12:envelopeTarget>this.microphoneReference?.025:.35;this.microphoneReference+=(envelopeTarget-this.microphoneReference)*(1-Math.exp(-dt/envelopeTau));this.microphonePlayhead=this.microphoneWrite-2;}}

  render(parameters:DspParameters){this.updateMotion(parameters);const size=this.size,ctx=this.context,sources=this.propagationSources(parameters);ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);if(!this.imageData)this.imageData=ctx.createImageData(size,size);const pixels=this.imageData.data,screen=parameters.rgbBlend==='screen'&&(parameters.pressureLayerColor==='mono'||parameters.palette!=='mono'),pulse=this.pulseEnvelope*parameters.rmsPulseDepth,colorPulse=parameters.rmsLuminosity?this.pulseEnvelope*parameters.colorPulseDepth:0,gain=Math.pow(10,parameters.exposure/40),states=sources.map((source,index)=>({source,color:parameters.pressureLayerColor==='mono'?this.monochromeColor(source):this.sourceColor(index,sources.length,parameters.palette),geometry:this.geometry(source,parameters),amplitude:this.sourceAmplitude(source)})),samples=new Float32Array(states.length);let minimum=Infinity,maximum=-Infinity;
    const historical = parameters.pressurePropagation === 'historical';
    const combined = parameters.layerSource === 'combined' && sources.length > 1;
    const sampleMixedPressure = !historical && combined && usesDefaultPressureMotion(parameters)
      ? this.prepareMixedPressure(sources, states.map(state => state.geometry), parameters)
      : null;
    const useSeparatedColors = parameters.pressureComposition === 'separated' && parameters.pressureLayerColor === 'source';
    const sourceColorStops = useSeparatedColors ? states.map(({color}) => [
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
    for(let pixel=0;pixel<size*size;pixel++){const y=Math.floor(pixel/size)+.5,x=pixel%size+.5,offset=pixel*4;let sum=0;for(let index=0;index<states.length;index++){const state=states[index],time=travelingWaveTime(this.elapsed,this.distanceMeters(x,y,state.geometry)),value=historical?this.historicalPressure(state.source,sources,time,combined,parameters):sampleMixedPressure?sampleMixedPressure(time):combined?this.sumPressureSources(sources,time,parameters):this.sourceSignalAt(state.source,time,parameters);samples[index]=value;sum+=value;}if(y===sliceY){
      const column = Math.floor(x);
      this.pressureSlice[column] = sum;
      for (let index = 0; index < samples.length; index++) this.pressureLayerSlices[index].values[column] = samples[index];
    }minimum=Math.min(minimum,sum);maximum=Math.max(maximum,sum);if(parameters.pressureComposition==='combined'){let normalized=clamp(sum*gain,-1,1);if(parameters.rmsPulse==='thickness')normalized=Math.sign(normalized)*(1-Math.pow(1-Math.abs(normalized),1+pulse));else if(parameters.rmsPulse==='opacity')normalized=clamp(normalized*(1+pulse),-1,1);const grayscale=127.5+127.5*normalized,color=parameters.pressureLayerColor==='mono'?[grayscale,grayscale,grayscale]:colorAt(spectralStops,.5+.5*normalized);pixels[offset]=color[0];pixels[offset+1]=color[1];pixels[offset+2]=color[2];
      }else if(parameters.pressureComposition==='organic'){let signed=clamp(sum*gain,-1,1);if(parameters.rmsPulse==='thickness')signed=Math.sign(signed)*(1-Math.pow(1-Math.abs(signed),1+pulse));else if(parameters.rmsPulse==='opacity')signed=clamp(signed*(1+pulse),-1,1);const strength=clamp(Math.max(0,signed)*(1+colorPulse));let weight=0,red=0,green=0,blue=0;for(let layerIndex=0;layerIndex<states.length;layerIndex++){const contribution=Math.max(0,samples[layerIndex]*gain),color=states[layerIndex].color;weight+=contribution;red+=color[0]*contribution;green+=color[1]*contribution;blue+=color[2]*contribution;}const color=weight>0?[red/weight,green/weight,blue/weight]:[0,0,0];if(screen){pixels[offset]=strength*color[0];pixels[offset+1]=strength*color[1];pixels[offset+2]=strength*color[2];}else{pixels[offset]=255-strength*(255-color[0]);pixels[offset+1]=255-strength*(255-color[1]);pixels[offset+2]=255-strength*(255-color[2]);}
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
          const left = sourceColorStops[layerIndex][index];
          const right = sourceColorStops[layerIndex][index + 1];
          const layerRed = Math.round(left[0] + (right[0] - left[0]) * fraction);
          const layerGreen = Math.round(left[1] + (right[1] - left[1]) * fraction);
          const layerBlue = Math.round(left[2] + (right[2] - left[2]) * fraction);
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
    this.compositeRange=states.length?[minimum,maximum]:[0,0];ctx.putImageData(this.imageData,0,0);return this.canvas;}

  diagnostics(){return{range:this.compositeRange,microphoneLagSamples:Math.max(0,this.microphoneWrite-2-this.microphonePlayhead)};}

  private sources(parameters:DspParameters):PhysicalSource[]{const active:Array<{kind:'oscillator';oscillator:DspOscillator}|{kind:'microphone'}>=parameters.oscillators.filter(item=>item.playing).map(oscillator=>({kind:'oscillator',oscillator:usesDefaultPressureMotion(parameters)?oscillator:{
    ...oscillator, frequency: pressureVisualFrequency(oscillator.frequency, parameters) / pressureClockRate,
  }}));if(parameters.microphone.enabled)active.push({kind:'microphone'});return active.map((source,index)=>({...source,index,count:active.length,direction:layerDirectionDegrees(source.kind==='oscillator'?source.oscillator.direction:parameters.microphone.direction,index,active.length,parameters)}));}
  private updateMotion(parameters: DspParameters) {
    const key = [parameters.pressurePitchMapping, parameters.pressureSpacing, parameters.pressureSpeed, parameters.pressureScale].join(':');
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
    if (parameters.mode !== 'pressure' || parameters.pressurePropagation !== 'historical') {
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
      entry.history.record(this.elapsed, frequency, this.sourceAmplitude(source), waveform, phase * Math.PI / 180);
      this.emissions.set(key, entry);
    }
    const travel = Math.max(1, ...Array.from(this.emissions.values(), entry => this.propagationDelay(entry.source, parameters)));
    for (const [key, entry] of this.emissions) {
      if (!active.has(key)) {
        const {frequency, waveform, phase} = entry.source.oscillator;
        entry.stoppedAt ??= this.elapsed;
        entry.history.record(entry.stoppedAt, frequency, 0, waveform, phase * Math.PI / 180);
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

  private historicalPressure(layer: PhysicalSource, sources: PhysicalSource[], time: number, combined: boolean, parameters: DspParameters) {
    // A linear source emits on both sides of its origin. PCM keeps the existing signed delay.
    const emissionTime = this.elapsed - Math.abs(this.elapsed - time) * this.delayScale;
    if (!combined) return this.historicalSourceAt(layer, time, emissionTime, parameters);
    if (layer.kind === 'oscillator' &&
        !this.emissions.get(this.emissionKey(layer))?.history.at(emissionTime)?.amplitude) return 0;
    let mixed = 0;
    for (const source of sources) mixed += this.historicalSourceAt(source, time, emissionTime, parameters);
    return mixed;
  }

  private historicalSourceAt(source: PhysicalSource, time: number, emissionTime: number, parameters: DspParameters) {
    if (source.kind === 'microphone') return this.sourceSignalAt(source, time, parameters);
    const emission = this.emissions.get(this.emissionKey(source))?.history.at(emissionTime);
    if (!emission?.amplitude) return 0;
    return emission.amplitude * oscillatorPressure(emission.waveform, emission.frequency, emissionTime - emission.time, emission.phase);
  }

  private prepareMixedPressure(
    sources: PhysicalSource[],
    geometries: ReturnType<PlaneState['geometry']>[],
    parameters: DspParameters,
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
      return (time: number) => this.sumPressureSources(sources, time, parameters);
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
    const rate = this.microphoneRate * Math.ceil(384000 / this.microphoneRate);
    const first = Math.floor((earliest - this.elapsed) * rate) - 1;
    const length = Math.ceil((latest - this.elapsed) * rate) - first + 2;
    if (this.mixedPressure.length < length) this.mixedPressure = new Float64Array(length);
    const values = this.mixedPressure;
    const start = this.elapsed + first / rate;
    for (let index = 0; index < length; index++) {
      values[index] = this.sumPressureSources(buffered, start + index / rate, parameters);
    }

    // Do not interpolate across the abrupt start or end of available mic history.
    const hasMic = parameters.microphone.enabled;
    const micStart = this.elapsed + (this.microphoneOldest - this.microphonePlayhead) / this.microphoneRate;
    const micEnd = this.elapsed + (this.microphoneWrite - 1 - this.microphonePlayhead) / this.microphoneRate;
    const step = 1 / rate;
    return (time: number) => {
      const position = (time - start) * rate;
      const left = Math.floor(position);
      if (left < 0 || left + 1 >= length ||
          (hasMic && (Math.abs(time - micStart) <= step || Math.abs(time - micEnd) <= step))) {
        return this.sumPressureSources(sources, time, parameters);
      }
      const mixed = values[left] + (values[left + 1] - values[left]) * (position - left);
      return mixed + this.sumPressureSources(sharp, time, parameters);
    };
  }

  private sumPressureSources(sources: PhysicalSource[], time: number, parameters: DspParameters) {
    let mixed = 0;
    for (const source of sources) mixed += this.sourceSignalAt(source, time, parameters);
    return mixed;
  }

  private sourceAmplitude(source:PhysicalSource){return source.kind==='oscillator' ? .35*Math.pow(10,source.oscillator.levelDb/20) : Math.max(.006,this.microphoneReference);}
  private sourceSignalAt(source:PhysicalSource,time:number,parameters:DspParameters){if(source.kind==='oscillator')return this.sourceAmplitude(source)*oscillatorPressure(source.oscillator.waveform,source.oscillator.frequency,this.delayScale===1?time:this.elapsed+(time-this.elapsed)*this.delayScale,source.oscillator.phase*Math.PI/180);const position=this.microphonePlayhead+(time-this.elapsed)*this.microphoneRate,left=Math.floor(position),fraction=position-left;if(left<this.microphoneOldest||left+1>=this.microphoneWrite)return 0;const sample=this.microphoneHistory[left%this.microphoneHistory.length]+(this.microphoneHistory[(left+1)%this.microphoneHistory.length]-this.microphoneHistory[left%this.microphoneHistory.length])*fraction;return sample*parameters.microphone.visualInfluence;}
  private geometry(source:PhysicalSource,parameters:DspParameters){const radians=source.direction*Math.PI/180,dx=Math.cos(radians),dy=Math.sin(radians),corner=this.size*Math.SQRT2/2,origin=layerOrigin(source.index,source.count,parameters),sourceX=this.size/2+origin.x/570*this.size*(referenceFieldMeters/this.fieldMeters),sourceY=this.size/2+origin.y/570*this.size*(referenceFieldMeters/this.fieldMeters);return{dx,dy,corner,radial:parameters.waveGeometry==='radial',sourceX,sourceY};}
  private distanceMeters(x:number,y:number,geometry:ReturnType<PlaneState['geometry']>){if(!geometry.radial){const localX=(x-geometry.sourceX)/this.size,localY=(y-geometry.sourceY)/this.size;return directionalDistanceMeters(localX,localY,Math.atan2(geometry.dy,geometry.dx)*180/Math.PI,PLANE_SPATIAL_SCALE_METERS);}return Math.hypot(x-geometry.sourceX,y-geometry.sourceY)*PLANE_SPATIAL_SCALE_METERS/this.size;}
  private sourceColor(index:number,count:number,palette:string){if(palette==='mono')return[0,0,0];const anchors=palettes[palette]??palettes.spectral,position=count<=1?3.5:index/(count-1)*7,left=Math.min(6,Math.floor(position)),fraction=position-left,a=hexRgb(anchors[left]),b=hexRgb(anchors[left+1]);return a.map((value,channel)=>value+(b[channel]-value)*fraction);}
  private monochromeColor(source:PhysicalSource){const identity=source.kind==='oscillator'?(source.oscillator.sourceVoiceKey??source.oscillator.id):'microphone',luminance=monochromeSourceLuminance(identity);return[luminance,luminance,luminance];}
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

  constructor(private canvas:HTMLCanvasElement,parameters:DspParameters){this.parameters=parameters;this.context=canvas.getContext('2d',{alpha:false})!;}
  setParameters(parameters:DspParameters){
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
    this.dirty = true;
  }
  resize(width:number,height:number,pixelRatio:number){const nextWidth=Math.max(1,width),nextHeight=Math.max(1,height),nextRatio=Math.max(1,pixelRatio),logicalChanged=nextWidth!==this.width||nextHeight!==this.height||nextRatio!==this.pixelRatio;this.width=nextWidth;this.height=nextHeight;this.pixelRatio=nextRatio;if(logicalChanged)this.dirty=true;if(this.canvas.width!==Math.round(nextWidth*nextRatio)||this.canvas.height!==Math.round(nextHeight*nextRatio)){this.canvas.width=Math.round(nextWidth*nextRatio);this.canvas.height=Math.round(nextHeight*nextRatio);this.context.setTransform(nextRatio,0,0,nextRatio,0,0);this.dirty=true;}}
  render(now:number){if(!Number.isFinite(now)||!this.dirty)return;this.dirty=false;const p=this.parameters,waveformHeight=this.waveformHeight(),size=this.rasterSize(waveformHeight),plane=p.mode==='pressure',sources=visualSources(p);this.canvas.dataset.layerDirections=sources.map((source,index)=>layerDirectionDegrees(source.direction,index,sources.length,p)).join(',');this.canvas.dataset.layerOrigins=sources.map((_,index)=>{const origin=layerOrigin(index,sources.length,p);return`${origin.x.toFixed(2)}:${origin.y.toFixed(2)}`}).join(',');this.context.fillStyle='#050919';this.context.fillRect(0,0,this.width,this.height);if(plane){this.renderPressure(p,size,waveformHeight);const diagnostics=this.plane.diagnostics();delete this.canvas.dataset.planeOverlays;this.canvas.dataset.planePressureRange=diagnostics.range.join(',');this.canvas.dataset.planeMicrophoneLagSamples=String(diagnostics.microphoneLagSamples);}else {if(p.mode==='timeFrequency')this.renderHistory(size,waveformHeight);else this.renderSpectrum(size,waveformHeight);this.renderWaveform(waveformHeight);}}
  destroy(){this.fftRaster.width=this.fftRaster.height=this.historyRaster.width=this.historyRaster.height=0;}

  private renderPressure(parameters: DspParameters, size: number, waveformHeight: number) {
    const calibration = parameters.pressureScale === 'calibrated' ? this.calibration : null;
    if (!calibration) {
      this.plane.resize(size, parameters.pressureScale === 'reference' ? parameters.pressureFieldWidth : referenceFieldMeters);
      const {x, side} = this.drawContained(this.plane.render(parameters), waveformHeight);
      this.renderPressureSlice(waveformHeight, x, side, 0, size);
      return;
    }

    // Render a square large enough to cover the viewport, then crop without stretching.
    const height = Math.max(1, this.height - waveformHeight);
    const side = Math.max(this.width, height);
    const raster = Math.max(2, Math.round(Math.min(side * this.pixelRatio, 480)));
    this.canvas.dataset.internalRaster = `${raster}x${raster}`;
    this.plane.resize(raster, side / calibration);
    const field = this.plane.render(parameters);
    const cropWidth = this.width / side * raster;
    const cropHeight = height / side * raster;
    this.context.imageSmoothingEnabled = true;
    this.context.imageSmoothingQuality = 'high';
    this.context.drawImage(field, (raster-cropWidth)/2, (raster-cropHeight)/2, cropWidth, cropHeight,
      0, waveformHeight, this.width, height);
    this.canvas.dataset.visualBounds = [0,waveformHeight,this.width,height].map(value=>value.toFixed(2)).join(',');
    this.renderPressureSlice(waveformHeight, 0, this.width, (raster - cropWidth) / 2, cropWidth);
  }

  private renderPressureSlice(height: number, left: number, width: number, sourceLeft: number, sourceWidth: number) {
    delete this.canvas.dataset.waveformWindow;
    delete this.canvas.dataset.waveformSources;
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
    ctx.fillText('Pressure cross-section', 8, 13);
    ctx.restore();
  }

  private renderSpectrum(size:number,waveformHeight:number){const p=this.parameters,channels=this.spectral.allValues(p);if(!this.fftImage||this.fftImage.width!==size)this.fftImage=new ImageData(size,size);const data=this.fftImage.data,visible=visualSources(p),layers=this.spectrumGeometry(size,p,visible),layerValues=p.spectrumSource==='modeled'?this.modeledLayerValues(layers.length):p.layerSource==='separate'?[...p.oscillators.filter(source=>source.playing).map(source=>this.sourceSpectral.get(source.id)?.allValues(p)[source.band]??this.emptySpectrum),...(p.microphone.enabled?[this.sourceSpectral.get('microphone')?.allValues(p).raw??this.emptySpectrum]:[])]:layers.map(()=>channels.raw),samples=new Float32Array(layers.length);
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
    const oscillators = p.oscillators.filter(source => source.playing);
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
    const mic = p.microphone.enabled
      ? p.analysis === 'cwt' ? frame.sourceCwtBandsDb?.microphone : frame.sourceFftBandsDb?.microphone
      : undefined;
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
        let power = mic ? Math.pow(10, mic[index] / 10) : 0;
        for (const source of powers) power += source[index];
        return spectrumPowerToDb(power);
      });
      const mix = update('mix', db, 'raw');
      return Array.from({length: layerCount}, () => mix);
    }

    const layers = powers.map((power, index) => update(
      'oscillator:' + oscillators[index].id,
      Float32Array.from(power, spectrumPowerToDb),
      oscillators[index].band,
    ));
    if (p.microphone.enabled) layers.push(mic ? update('microphone', mic, 'raw') : this.emptySpectrum);
    return layers;
  }

  private spectrumGeometry(size:number,p:DspParameters,visible:ReturnType<typeof visualSources>){const identities=visible.map(source=>`${source.direction}:${source.band}`).join('|'),key=[size,p.spectrumDisplayBands,p.waveGeometry,p.radialExtent,p.frequencyAxis,p.layerSource,p.layerLayout,p.layerRotation,p.layoutRadius,p.xSpacing,p.ySpacing,p.angleStep,p.angleOffset,identities].join(':');if(key===this.spectrumGeometryKey)return this.spectrumGeometryLayers;this.spectrumGeometryKey=key;this.spectrumGeometryBuilds++;this.canvas.dataset.spectrumGeometryBuilds=String(this.spectrumGeometryBuilds);this.spectrumGeometryLayers=visible.map((source,index)=>{const angle=layerDirectionDegrees(source.direction,index,visible.length,p)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle),origin=layerOrigin(index,visible.length,p),x=origin.x/570,y=origin.y/570,channel=p.layerSource==='combined'?'raw':source.band,positions=new Float32Array(size*size),range=channel==='low'?[DSP_MIN_HZ,350]:channel==='mid'?[350,1500]:channel==='high'?[1500,DSP_MAX_HZ]:[DSP_MIN_HZ,DSP_MAX_HZ];for(let pixel=0;pixel<positions.length;pixel++){const px=pixel%size,py=Math.floor(pixel/size),cx=(px+.5)/size-.5,cy=(py+.5)/size-.5;let u;if(p.waveGeometry==='radial')u=clamp(Math.hypot(cx-x,cy-y)/(p.radialExtent/570));else{const projected=(cx-x)*cos+(cy-y)*sin,extent=.5*(Math.abs(cos)+Math.abs(sin));u=clamp((projected+extent)/(2*extent));}const frequency=p.frequencyAxis==='linear'?range[0]+(range[1]-range[0])*u:range[0]*Math.pow(range[1]/range[0],u);positions[pixel]=clamp(Math.log(frequency/DSP_MIN_HZ)/Math.log(DSP_MAX_HZ/DSP_MIN_HZ),0,1)*(p.spectrumDisplayBands-1);}return{angle,cos,sin,x,y,channel,positions};});return this.spectrumGeometryLayers;}

  private renderHistory(size:number,waveformHeight:number){if(this.historyRaster.width!==size||this.historyRaster.height!==size){this.historyRaster.width=size;this.historyRaster.height=size;this.historyContext=this.historyRaster.getContext('2d',{alpha:false})!;this.historyContext.fillStyle='#050919';this.historyContext.fillRect(0,0,size,size);this.lastHistorySequence=-1;}const frame=this.frame;if(frame&&frame.sequence!==this.lastHistorySequence){this.lastHistorySequence=frame.sequence;this.historyContext.drawImage(this.historyRaster,1,0,size-1,size,0,0,size-1,size);const values=this.spectral.values('raw',this.parameters),column=this.historyContext.createImageData(1,size);for(let y=0;y<size;y++){const u=1-y/(size-1),frequency=this.parameters.frequencyAxis==='linear'?DSP_MIN_HZ+(DSP_MAX_HZ-DSP_MIN_HZ)*u:DSP_MIN_HZ*Math.pow(DSP_MAX_HZ/DSP_MIN_HZ,u),position=clamp(Math.log(frequency/DSP_MIN_HZ)/Math.log(DSP_MAX_HZ/DSP_MIN_HZ),0,1)*(DSP_BANDS-1),left=Math.floor(position),right=Math.min(DSP_BANDS-1,left+1),value=values[left]+(values[right]-values[left])*(position-left),color=colorAt(spectralStops,value),offset=4*y;column.data[offset]=color[0];column.data[offset+1]=color[1];column.data[offset+2]=color[2];column.data[offset+3]=255;}this.historyContext.putImageData(column,size-1,0);}this.drawContained(this.historyRaster,waveformHeight);}

  private waveformHeight(){return this.frame?.waveform.length?Math.max(58,Math.min(86,this.height*.14)):0;}
  private rasterSize(waveformHeight:number){const side=Math.min(this.width,this.height-waveformHeight),size=Math.max(2,Math.round(Math.min(side*this.pixelRatio,480)));this.canvas.dataset.internalRaster=`${size}x${size}`;return size;}
  private drawContained(source:HTMLCanvasElement,waveformHeight:number){const availableHeight=this.height-waveformHeight,side=Math.min(this.width,availableHeight),x=(this.width-side)/2,y=waveformHeight+(availableHeight-side)/2;this.context.imageSmoothingEnabled=true;this.context.imageSmoothingQuality='high';this.context.drawImage(source,x,y,side,side);this.canvas.dataset.visualBounds=[x,y,side,side].map(value=>value.toFixed(2)).join(',');return {x,y,side};}

  private renderWaveform(height:number){const frame=this.frame;if(!frame||!height)return;const points=Math.max(2,Math.ceil(this.width*this.pixelRatio)),duration=.05,end=frame.timestamp/1000,p=this.parameters,traces:Array<{values:Float32Array;color:string}> = [],anchors=palettes[p.palette]??palettes.spectral;
    const liveStart = end - duration;
    const reference = p.oscillators.find(source => source.playing);
    let start = reference ? oscillatorTriggerTime(reference, liveStart) : liveStart;
    const mic = p.microphone.enabled ? frame.microphoneWaveform : undefined;
    const micDelay = virtualListenerDistanceMeters(p.microphone.direction) / SOUND_SPEED_METERS_PER_SECOND;
    let triggered = reference !== undefined;
    if (!reference && mic?.length) {
      const latestStart = mic.length - 1 - (duration + micDelay) * frame.sampleRate;
      const crossing = microphoneTriggerSample(mic, latestStart, frame.sampleRate);
      if (crossing !== undefined) {
        start += (crossing - latestStart) / frame.sampleRate;
        triggered = true;
      }
    }
    for(let sourceIndex=0;sourceIndex<p.oscillators.length;sourceIndex++){const source=p.oscillators[sourceIndex];if(!source.playing)continue;const values=new Float32Array(points);for(let index=0;index<points;index++)values[index]=modeledOscillatorPressureAtListener(source,start+duration*index/(points-1));const color=hexRgb(anchors[sourceIndex%anchors.length]);traces.push({values,color:`rgba(${color[0]},${color[1]},${color[2]},.5)`});}if(p.microphone.enabled&&frame.microphoneWaveform?.length){const values=new Float32Array(points),input=frame.microphoneWaveform,delay=virtualListenerDistanceMeters(p.microphone.direction)/SOUND_SPEED_METERS_PER_SECOND;for(let index=0;index<points;index++){const offset=start-end+duration*index/(points-1)-delay,position=input.length-1+offset*frame.sampleRate,left=Math.floor(position),fraction=position-left;if(left>=0&&left+1<input.length)values[index]=input[left]+(input[left+1]-input[left])*fraction;}traces.push({values,color:'rgba(54,91,76,.48)'});}const combined=new Float32Array(points);for(const trace of traces)for(let index=0;index<points;index++)combined[index]+=trace.values[index];// Size the display for the maximum possible sum, independent of relative phase.
    const oscillatorHeadroom = p.oscillators.reduce((sum, source) =>
      sum + (source.playing ? .35 * Math.pow(10, source.levelDb / 20) : 0), 0);
    let microphoneHeadroom = 0;
    if (mic?.length) {
      for (const value of traces[traces.length - 1].values) microphoneHeadroom = Math.max(microphoneHeadroom, Math.abs(value));
    }
    const peak = Math.max(.12, oscillatorHeadroom + microphoneHeadroom);const middle=height/2,ctx=this.context,gain=height*.34/peak;ctx.fillStyle='rgba(250,250,250,.96)';ctx.fillRect(0,0,this.width,height);ctx.strokeStyle='rgba(40,48,58,.24)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,middle+.5);ctx.lineTo(this.width,middle+.5);ctx.stroke();const draw=(values:Float32Array,color:string,width:number)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';ctx.beginPath();for(let index=0;index<points;index++){const x=index/(points-1)*this.width,y=middle-values[index]*gain;if(index)ctx.lineTo(x,y);else ctx.moveTo(x,y);}ctx.stroke()};for(const trace of traces)draw(trace.values,trace.color,1);draw(combined,'#111820',1.8);this.canvas.dataset.waveformSources=String(traces.length);this.canvas.dataset.waveformWindow='50ms';ctx.fillStyle='#38414b';ctx.font='11px sans-serif';ctx.fillText('virtual-listener pressure',8,13);ctx.textAlign='right';ctx.fillText(triggered ? '50 ms · Triggered' : '50 ms',this.width-8,height-7);ctx.textAlign='start';}
}
