import { modelOscillatorPower, spectrumPowerToDb } from './modeled-spectrum';
import {activeMicSlots, micSettings, type DspParameters} from './course';

export const DSP_BANDS = 256;
export const DSP_MIN_HZ = 60;
export const DSP_MAX_HZ = 6000;
export const DSP_ANALYSIS_INTERVAL_MS = 50;

export function dspBandFrequency(index: number) {
  return DSP_MIN_HZ * Math.pow(DSP_MAX_HZ / DSP_MIN_HZ, index / (DSP_BANDS - 1));
}

export interface DspOscillatorConfig {
  id: string;
  frequency: number;
  waveform: OscillatorType;
  level: number;
  cutoff: number;
  q: number;
  generating: boolean;
  analyzing: boolean;
  audible: boolean;
}

export interface DspAnalysisFrame {
  sequence: number;
  timestamp: number;
  sampleRate: number;
  fftSize: number;
  fftBinsDb: Float32Array<ArrayBuffer>;
  fftBandsDb: Float32Array<ArrayBuffer>;
  cwtBandsDb?: Float32Array<ArrayBuffer>;
  sourceCwtBandsDb?: Record<string, Float32Array<ArrayBuffer>>;
  sourceFftBandsDb?: Record<string, Float32Array<ArrayBuffer>>;
  waveform: Float32Array<ArrayBuffer>;
  /** Latest microphone analyser window for the responsive waveform strip. */
  microphoneWaveform?: Float32Array<ArrayBuffer>;
  /** New, contiguous microphone samples captured since the preceding frame. */
  microphoneSamples?: Float32Array<ArrayBuffer>;
  slotMicrophoneSamples?: Record<string,Float32Array<ArrayBuffer>>;
  rms: number;
  /** Wall-clock duration of the shared analysis pass, for diagnostics only. */
  analysisDurationMs?: number;
}

export interface DspEngineStatus {
  state: 'idle' | 'running' | 'paused' | 'error';
  source: 'oscillator' | 'microphone' | 'mixed';
  message: string;
}

export interface DspEngineContract {
  configure(parameters: DspParameters, oscillators?: DspOscillatorConfig[]): void;
  start(): Promise<void>;
  useMicrophone(options?: { deviceId?: string; channel?: number }): Promise<void>;
  disableMicrophone(): void;
  pause(paused: boolean): Promise<void>;
  subscribe(listener: (frame: DspAnalysisFrame) => void): () => void;
  subscribeStatus(listener: (status: DspEngineStatus) => void): () => void;
  getLatestFrame(): DspAnalysisFrame | null;
  getStatus(): DspEngineStatus;
  destroy(): Promise<void>;
}

interface OscillatorVoice {
  oscillator: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  analyser: AnalyserNode;
  fftData: Float32Array<ArrayBuffer>;
  cwt?: {analyser: AnalyserNode; smoothed: Float32Array};
  analysisConnected: boolean;
  monitorConnected: boolean;
}

interface CwtKernel {
  real: Float32Array<ArrayBuffer>;
  imaginary: Float32Array<ArrayBuffer>;
  radius: number;
  scale: number;
}

const mediaConstraints=(deviceId?:string):MediaStreamConstraints=>({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:8},...(deviceId?{deviceId:{exact:deviceId}}:{})},video:false});

export function oscillatorsFromParameters(parameters: DspParameters): DspOscillatorConfig[] {
  return parameters.oscillators.filter(slot => slot.source !== 'mic').map(item=>({id:item.id,frequency:item.frequency,waveform:item.waveform,level:Math.pow(10,item.levelDb/20)*.35,cutoff:item.cutoff,q:.707,generating:item.playing,analyzing:item.playing,audible:item.playing&&!parameters.monitorMuted}));
}

interface MicSlotGraph {
  filter: BiquadFilterNode;
  gain: GainNode;
  fft: AnalyserNode;
  time: AnalyserNode;
  cwt?: {analyser:AnalyserNode; smoothed:Float32Array<ArrayBuffer>};
  capture?: AudioWorkletNode;
  sink?: GainNode;
  blocks: Float32Array[];
}

export class DspEngine implements DspEngineContract {
  private parameters: DspParameters;
  private oscillatorConfigs: DspOscillatorConfig[];
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private cwtAnalyser: AnalyserNode | null = null;
  private analysisBus: GainNode | null = null;
  private monitorBus: GainNode | null = null;
  private voices = new Map<string, OscillatorVoice>();
  private slotMicStream: MediaStream | null = null;
  private slotMicInput: MediaStreamAudioSourceNode | null = null;
  private slotMicRequest: Promise<void> | null = null;
  private slotMicEpoch = 0;
  private slotMics = new Map<string,MicSlotGraph>();
  private slotCaptureModule: Promise<void> | null = null;
  private disposed = false;

  hasSlotMicrophone() { return this.slotMicStream !== null; }

  async connectSlotMicrophone() {
    if (this.slotMicRequest) return this.slotMicRequest;
    if (this.slotMicStream || this.disposed) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access requires HTTPS or localhost. Open the sketch on one of those addresses and try again.');
    }
    this.ensureGraph();
    const context = this.context!;
    const epoch = this.slotMicEpoch;
    const request = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(mediaConstraints());
        if (this.disposed || epoch !== this.slotMicEpoch) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        this.slotMicStream = stream;
        this.slotMicInput = context.createMediaStreamSource(stream);
        this.syncSlotMics();
        await this.start();
      } catch (error) {
        this.releaseSlotMicrophone();
        this.setStatus('error', `Microphone unavailable: ${error instanceof Error ? error.message : 'permission denied'}`);
        throw error;
      }
    })();
    this.slotMicRequest = request;
    try { await request; } finally { this.slotMicRequest = null; }
  }

  private releaseSlotMicrophone() {
    for (const id of this.slotMics.keys()) this.removeSlotMic(id);
    this.slotMicInput?.disconnect();
    this.slotMicStream?.getTracks().forEach(track => track.stop());
    this.slotMicInput = null;
    this.slotMicStream = null;
  }

  private removeSlotMic(id:string) {
    const graph = this.slotMics.get(id);
    if (!graph) return;
    this.slotMicInput?.disconnect(graph.filter);
    graph.filter.disconnect();
    graph.gain.disconnect();
    if (graph.capture) graph.capture.port.onmessage = null;
    graph.capture?.disconnect();
    graph.sink?.disconnect();
    this.slotMics.delete(id);
  }

  private syncSlotMics() {
    const input = this.slotMicInput, context = this.context;
    if (!input || !context || !this.analysisBus) return;
    const slots = activeMicSlots(this.parameters);
    const ids = new Set(slots.map(slot => slot.id));
    for (const id of this.slotMics.keys()) if (!ids.has(id)) this.removeSlotMic(id);
    for (const slot of slots) {
      let graph = this.slotMics.get(slot.id);
      const mic = micSettings(slot);
      if (!graph) {
        const filter = context.createBiquadFilter(), gain = context.createGain();
        const fft = context.createAnalyser(), time = context.createAnalyser();
        filter.type = 'lowpass';
        filter.frequency.value = mic.cutoff;
        gain.gain.value = Math.pow(10,mic.gainDb/20);
        fft.smoothingTimeConstant = 0;
        fft.minDecibels = -120;
        fft.maxDecibels = 0;
        time.fftSize = 8192;
        input.connect(filter);
        filter.connect(gain);
        gain.connect(fft);
        gain.connect(time);
        gain.connect(this.analysisBus);
        graph = {filter,gain,fft,time,blocks:[]};
        this.slotMics.set(slot.id,graph);
        void this.installSlotCapture(slot.id,graph,context);
      }
      if (graph.fft.fftSize !== this.parameters.fftSize) graph.fft.fftSize = this.parameters.fftSize;
      graph.filter.frequency.setTargetAtTime(mic.cutoff,context.currentTime,.01);
      graph.gain.gain.setTargetAtTime(Math.pow(10,mic.gainDb/20),context.currentTime,.01);
    }
  }

  private async installSlotCapture(id:string, graph:MicSlotGraph, context:AudioContext) {
    if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    try {
      this.slotCaptureModule ??= context.audioWorklet.addModule('/dsp-for-artists/microphone-capture-worklet.js');
      await this.slotCaptureModule;
      if (this.slotMics.get(id) !== graph) return;
      const capture = new AudioWorkletNode(context,'dsp-microphone-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      const sink = context.createGain();
      sink.gain.value = 0;
      capture.port.onmessage = ({data}) => {
        if (data instanceof Float32Array && data.length) {
          graph.blocks.push(data);
          if (graph.blocks.length > 32) graph.blocks.shift();
        }
      };
      graph.gain.connect(capture);
      capture.connect(sink);
      sink.connect(context.destination);
      graph.capture = capture;
      graph.sink = sink;
    } catch { /* Use the analyser suffix if AudioWorklet is unavailable. */ }
  }

  private microphoneStream: MediaStream | null = null;
  private microphoneSource: MediaStreamAudioSourceNode | null = null;
  private microphoneSplitter: ChannelSplitterNode | null = null;
  private microphoneFilter: BiquadFilterNode | null = null;
  private microphoneGain: GainNode | null = null;
  private microphoneCwtAnalyser: AnalyserNode | null = null;
  private microphoneCwtSmoothed = new Float32Array(DSP_BANDS).fill(-120);
  private microphoneAnalyser: AnalyserNode | null = null;
  private microphoneFftAnalyser: AnalyserNode | null = null;
  private microphoneFftData = new Float32Array(0);
  private microphoneCapture: AudioWorkletNode | null = null;
  private microphoneCaptureSink: GainNode | null = null;
  private microphoneBlocks: Float32Array[] = [];
  private microphoneConnected = false;
  private microphoneMonitorConnected = false;
  private microphoneEnabledRuntime = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sequence = 0;
  private latestFrame: DspAnalysisFrame | null = null;
  private listeners = new Set<(frame: DspAnalysisFrame) => void>();
  private statusListeners = new Set<(status: DspEngineStatus) => void>();
  private status: DspEngineStatus = { state: 'idle', source: 'oscillator', message: 'Waiting for audio permission' };
  private fftData = new Float32Array(0);
  private waveformData = new Float32Array(0);
  private cwtData = new Float32Array(0);
  private cwtKernels: CwtKernel[] | null = null;
  private cwtKernelKey = '';
  private cwtSmoothed = new Float32Array(DSP_BANDS).fill(-120);
  private previousAnalysisAt = 0;

  constructor(parameters: DspParameters) {
    this.parameters = parameters;
    this.microphoneEnabledRuntime = parameters.microphone.enabled;
    this.oscillatorConfigs = oscillatorsFromParameters(parameters);
  }

  configure(parameters: DspParameters, oscillators = oscillatorsFromParameters(parameters)) {
    const hadMicSlots = activeMicSlots(this.parameters).length > 0;
    const fftChanged = parameters.fftSize !== this.parameters.fftSize;
    const cwtChanged = parameters.cwtCycles !== this.parameters.cwtCycles;
    this.parameters = parameters;
    this.oscillatorConfigs = oscillators;
    if (!parameters.microphone.enabled) this.disableMicrophone();
    this.status = { ...this.status, source: this.sourceStatus() };
    if (!this.context) return;
    if (fftChanged && this.analyser) {
      this.analyser.fftSize = parameters.fftSize;
      this.fftData = new Float32Array(this.analyser.frequencyBinCount);
    }
    if (fftChanged && this.microphoneFftAnalyser) {
      this.microphoneFftAnalyser.fftSize = parameters.fftSize;
    }
    if (cwtChanged) this.cwtKernels = null;
    this.syncVoices();
    this.syncSlotMics();
    if (!activeMicSlots(parameters).length) {
      if (hadMicSlots) this.slotMicEpoch++;
      this.releaseSlotMicrophone();
    }
    this.syncInputRouting();
    if(this.status.state==='running')this.setStatus('running',this.sourceMessage());
  }

  startPreview() {
    if (!this.timer) this.timer = setInterval(() => this.analyze(), DSP_ANALYSIS_INTERVAL_MS);
  }

  private analyzePreview() {
    const sampleRate = 48000, fftSize = this.parameters.fftSize;
    const sources = this.parameters.oscillators.filter(source => source.playing && source.source !== 'mic');
    const sourceFftBandsDb: Record<string, Float32Array<ArrayBuffer>> = Object.create(null);
    const sourceCwtBandsDb: Record<string, Float32Array<ArrayBuffer>> = Object.create(null);
    const fft = new Float64Array(DSP_BANDS), cwt = new Float64Array(DSP_BANDS);
    for (const source of sources) {
      const power = modelOscillatorPower(source, 'fft', this.parameters.cwtCycles, sampleRate);
      sourceFftBandsDb[source.id] = Float32Array.from(power, spectrumPowerToDb);
      power.forEach((value, i) => { fft[i] += value; });
      if (this.parameters.analysis === 'cwt') {
        const values = modelOscillatorPower(source, 'cwt', this.parameters.cwtCycles, sampleRate);
        sourceCwtBandsDb[source.id] = Float32Array.from(values, spectrumPowerToDb);
        values.forEach((value, i) => { cwt[i] += value; });
      }
    }
    const timestamp = performance.now();
    const waveform = new Float32Array(fftSize);
    let energy = 0;
    for (let i = 0; i < waveform.length; i++) {
      const time = timestamp / 1000 + (i - waveform.length) / sampleRate;
      let value = 0;
      for (const source of sources) {
        const phase = ((time * source.frequency + source.phase / 360) % 1 + 1) % 1;
        const wave = source.waveform === 'square' ? (phase < .5 ? 1 : -1) : source.waveform === 'triangle' ? 1 - 4 * Math.abs(phase - .5) : source.waveform === 'sawtooth' ? 2 * phase - 1 : Math.sin(phase * 2 * Math.PI);
        value += .35 * Math.pow(10, source.levelDb / 20) * wave;
      }
      waveform[i] = value; energy += value * value;
    }
    const frame: DspAnalysisFrame = { sequence: ++this.sequence, timestamp, sampleRate, fftSize, fftBinsDb: new Float32Array(fftSize / 2).fill(-120), fftBandsDb: Float32Array.from(fft, spectrumPowerToDb), sourceFftBandsDb, cwtBandsDb: Float32Array.from(cwt, spectrumPowerToDb), sourceCwtBandsDb, waveform, rms: Math.sqrt(energy / waveform.length) };
    this.latestFrame = frame;
    for (const listener of this.listeners) listener(frame);
  }

  async start() {
    try {
      this.ensureGraph();
      await this.context!.resume();
      this.syncVoices();
      this.syncInputRouting();
      if (!this.timer) this.timer = setInterval(() => this.analyze(), DSP_ANALYSIS_INTERVAL_MS);
      this.setStatus('running', this.sourceMessage());
    } catch (error) {
      this.setStatus('error', `Audio unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      throw error;
    }
  }

  async useMicrophone(options: { deviceId?: string; channel?: number } = {}) {
    try {
      this.ensureGraph();
      if(this.microphoneStream)this.disableMicrophone();
      this.microphoneEnabledRuntime = true;
      if (!this.microphoneStream) {
        this.microphoneStream = await navigator.mediaDevices.getUserMedia(mediaConstraints(options.deviceId));
        this.microphoneSource = this.context!.createMediaStreamSource(this.microphoneStream);
        this.microphoneFilter = this.context!.createBiquadFilter();
        this.microphoneFilter.type = 'lowpass';
        this.microphoneGain = this.context!.createGain();
        this.microphoneAnalyser = this.context!.createAnalyser();
        this.microphoneAnalyser.fftSize = 8192;
        this.microphoneFftAnalyser = this.context!.createAnalyser();
        this.microphoneFftAnalyser.fftSize = this.parameters.fftSize;
        this.microphoneFftAnalyser.smoothingTimeConstant = 0;
        this.microphoneFftAnalyser.minDecibels = -120;
        this.microphoneFftAnalyser.maxDecibels = 0;
        const channel=Math.max(0,Math.min(31,Math.round(options.channel??0)));
        if(options.channel!==undefined){this.microphoneSplitter=this.context!.createChannelSplitter(Math.max(2,channel+1));this.microphoneSource.connect(this.microphoneSplitter);this.microphoneSplitter.connect(this.microphoneFilter,channel,0);}else this.microphoneSource.connect(this.microphoneFilter);
        this.microphoneFilter.connect(this.microphoneGain);
        this.microphoneGain.connect(this.microphoneAnalyser);
        this.microphoneGain.connect(this.microphoneFftAnalyser);
        await this.installMicrophoneCapture();
      }
      await this.context!.resume();
      this.syncInputRouting();
      if (!this.timer) this.timer = setInterval(() => this.analyze(), DSP_ANALYSIS_INTERVAL_MS);
      this.setStatus('running', this.sourceMessage());
    } catch (error) {
      this.setStatus('error', `Microphone unavailable: ${error instanceof Error ? error.message : 'permission denied'}`);
      throw error;
    }
  }

  disableMicrophone() {
    this.microphoneEnabledRuntime = false;
    if (this.microphoneConnected) this.microphoneGain?.disconnect(this.analysisBus!);
    if (this.microphoneMonitorConnected) this.microphoneGain?.disconnect(this.monitorBus!);
    this.microphoneConnected = false;
    this.microphoneMonitorConnected = false;
    this.microphoneSource?.disconnect();
    this.microphoneSplitter?.disconnect();
    this.microphoneFilter?.disconnect();
    this.microphoneGain?.disconnect();
    this.microphoneStream?.getTracks().forEach(track => track.stop());
    this.microphoneStream = null;
    this.microphoneSource = null;
    this.microphoneSplitter = null;
    this.microphoneFilter = null;
    this.microphoneGain = null;
    this.microphoneAnalyser = null;
    this.microphoneCwtAnalyser = null;
    this.microphoneCwtSmoothed.fill(-120);
    this.microphoneFftAnalyser = null;
    this.microphoneFftData = new Float32Array(0);
    if(this.microphoneCapture)this.microphoneCapture.port.onmessage=null;
    this.microphoneCapture?.disconnect();
    this.microphoneCaptureSink?.disconnect();
    this.microphoneCapture = null;
    this.microphoneCaptureSink = null;
    this.microphoneBlocks = [];
    this.status = { ...this.status, source: this.sourceStatus() };
  }

  async pause(paused: boolean) {
    if (!this.context) return;
    if (paused) {
      await this.context.suspend();
      this.setStatus('paused', 'Audio paused');
    } else {
      await this.context.resume();
      this.setStatus('running', this.sourceMessage());
    }
  }

  subscribe(listener: (frame: DspAnalysisFrame) => void) {
    this.listeners.add(listener);
    if (this.latestFrame) listener(this.latestFrame);
    return () => { this.listeners.delete(listener); };
  }

  subscribeStatus(listener: (status: DspEngineStatus) => void) {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => { this.statusListeners.delete(listener); };
  }

  getLatestFrame() { return this.latestFrame; }
  getStatus() { return this.status; }

  async destroy() {
    this.disposed = true;
    this.releaseSlotMicrophone();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.microphoneStream?.getTracks().forEach(track => track.stop());
    this.microphoneStream = null;
    for (const voice of this.voices.values()) {
      try { voice.oscillator.stop(); } catch {}
      voice.oscillator.disconnect();
      voice.filter.disconnect();
      voice.gain.disconnect();
      voice.analyser.disconnect();
    }
    this.voices.clear();
    const context = this.context;
    this.context = null;
    if (context && context.state !== 'closed') await context.close();
    this.listeners.clear();
    this.statusListeners.clear();
  }

  private ensureGraph() {
    if (this.context) return;
    this.context = new AudioContext();
    this.analysisBus = this.context.createGain();
    this.monitorBus = this.context.createGain();
    this.monitorBus.connect(this.context.destination);
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = this.parameters.fftSize;
    this.analyser.smoothingTimeConstant = 0;
    this.analyser.minDecibels = -120;
    this.analyser.maxDecibels = 0;
    this.cwtAnalyser = this.context.createAnalyser();
    this.cwtAnalyser.fftSize = 16384;
    this.cwtAnalyser.smoothingTimeConstant = 0;
    this.analysisBus.connect(this.analyser);
    this.analysisBus.connect(this.cwtAnalyser);
    this.fftData = new Float32Array(this.analyser.frequencyBinCount);
    this.waveformData = new Float32Array(this.analyser.fftSize);
    this.cwtData = new Float32Array(this.cwtAnalyser.fftSize);
    this.syncVoices();
  }

  private syncVoices() {
    if (!this.context || !this.analysisBus || !this.monitorBus) return;
    const wanted = new Set(this.oscillatorConfigs.filter(config => config.generating).map(config => config.id));
    for (const [id, voice] of this.voices) {
      if (wanted.has(id)) continue;
      try { voice.oscillator.stop(); } catch {}
      voice.oscillator.disconnect();
      voice.filter.disconnect();
      voice.gain.disconnect();
      this.voices.delete(id);
    }
    for (const config of this.oscillatorConfigs) {
      if (!config.generating) continue;
      let voice = this.voices.get(config.id);
      if (!voice) {
        const oscillator = this.context.createOscillator();
        const filter = this.context.createBiquadFilter();
        const gain = this.context.createGain();
        const analyser = this.context.createAnalyser();
        analyser.fftSize = this.parameters.fftSize;
        analyser.smoothingTimeConstant = 0;
        analyser.minDecibels = -120;
        analyser.maxDecibels = 0;
        filter.type = 'lowpass';
        oscillator.connect(filter);
        filter.connect(gain);
        gain.connect(analyser);
        oscillator.start();
        voice = { oscillator, filter, gain, analyser, fftData:new Float32Array(analyser.frequencyBinCount), analysisConnected: false, monitorConnected: false };
        this.voices.set(config.id, voice);
      }
      const now = this.context.currentTime;
      voice.oscillator.type = config.waveform;
      voice.oscillator.frequency.setTargetAtTime(config.frequency, now, 0.008);
      voice.filter.frequency.setTargetAtTime(config.cutoff, now, 0.01);
      voice.filter.Q.setTargetAtTime(config.q, now, 0.01);
      voice.gain.gain.setTargetAtTime(config.generating ? config.level : 0, now, 0.01);
      if(voice.analyser.fftSize!==this.parameters.fftSize){voice.analyser.fftSize=this.parameters.fftSize;voice.fftData=new Float32Array(voice.analyser.frequencyBinCount);}
      const analyze = config.analyzing;
      if (analyze !== voice.analysisConnected) {
        if (analyze) voice.gain.connect(this.analysisBus); else voice.gain.disconnect(this.analysisBus);
        voice.analysisConnected = analyze;
      }
      if (config.audible !== voice.monitorConnected) {
        if (config.audible) voice.gain.connect(this.monitorBus); else voice.gain.disconnect(this.monitorBus);
        voice.monitorConnected = config.audible;
      }
    }
  }

  private syncInputRouting() {
    if (!this.analysisBus) return;
    if(this.microphoneFilter&&this.microphoneGain){const now=this.context!.currentTime;this.microphoneFilter.frequency.setTargetAtTime(this.parameters.microphone.cutoff,now,.01);this.microphoneGain.gain.setTargetAtTime(Math.pow(10,this.parameters.microphone.gainDb/20),now,.01);}
    const microphoneShouldAnalyze = this.microphoneEnabledRuntime && this.parameters.microphone.analyzing && !!this.microphoneGain;
    if (microphoneShouldAnalyze !== this.microphoneConnected) {
      if (microphoneShouldAnalyze) this.microphoneGain!.connect(this.analysisBus);
      else this.microphoneGain?.disconnect(this.analysisBus);
      this.microphoneConnected = microphoneShouldAnalyze;
    }
    const microphoneShouldMonitor=this.microphoneEnabledRuntime&&this.parameters.microphone.monitoring&&!this.parameters.monitorMuted&&!!this.microphoneGain;
    if(microphoneShouldMonitor!==this.microphoneMonitorConnected){if(microphoneShouldMonitor)this.microphoneGain!.connect(this.monitorBus!);else this.microphoneGain?.disconnect(this.monitorBus!);this.microphoneMonitorConnected=microphoneShouldMonitor;}
    this.syncVoices();
  }

  private analyze() {
    const analysisStarted = performance.now();
    if (!this.context || !this.analyser || !this.cwtAnalyser || this.context.state !== 'running') { if (this.status.state !== 'paused') this.analyzePreview(); return; }
    if (this.fftData.length !== this.analyser.frequencyBinCount) this.fftData = new Float32Array(this.analyser.frequencyBinCount);
    if (this.waveformData.length !== this.analyser.fftSize) this.waveformData = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatFrequencyData(this.fftData);
    this.analyser.getFloatTimeDomainData(this.waveformData);
    const fftBinsDb = this.fftData.slice();
    const waveform = this.waveformData.slice();
    let microphoneWaveform:Float32Array<ArrayBuffer>|undefined;
    if(this.microphoneEnabledRuntime&&this.microphoneAnalyser){microphoneWaveform=new Float32Array(this.microphoneAnalyser.fftSize);this.microphoneAnalyser.getFloatTimeDomainData(microphoneWaveform);}
    let microphoneSamples:Float32Array<ArrayBuffer>|undefined;
    if(this.microphoneEnabledRuntime&&this.microphoneBlocks.length){const length=this.microphoneBlocks.reduce((sum,block)=>sum+block.length,0),samples=new Float32Array(length);let offset=0;for(const block of this.microphoneBlocks){samples.set(block,offset);offset+=block.length;}this.microphoneBlocks=[];microphoneSamples=samples;}
    else if(microphoneWaveform){const count=Math.min(microphoneWaveform.length,Math.round(this.context.sampleRate*DSP_ANALYSIS_INTERVAL_MS/1000));microphoneSamples=microphoneWaveform.slice(microphoneWaveform.length-count);}
    const fftBandsDb = this.fftBands(fftBinsDb);
    const sourceFftBandsDb:Record<string,Float32Array<ArrayBuffer>>={};
    for(const[id,voice]of this.voices){if(voice.fftData.length!==voice.analyser.frequencyBinCount)voice.fftData=new Float32Array(voice.analyser.frequencyBinCount);voice.analyser.getFloatFrequencyData(voice.fftData);sourceFftBandsDb[id]=this.fftBands(voice.fftData,voice.analyser.fftSize);}
    const slotMicrophoneSamples:NonNullable<DspAnalysisFrame['slotMicrophoneSamples']> = Object.create(null);
    for (const [id, graph] of this.slotMics) {
      const bins = new Float32Array(graph.fft.frequencyBinCount);
      graph.fft.getFloatFrequencyData(bins);
      sourceFftBandsDb[id] = this.fftBands(bins,graph.fft.fftSize);
      if (graph.blocks.length) {
        const samples = new Float32Array(graph.blocks.reduce((sum,block) => sum+block.length,0));
        let offset = 0;
        for (const block of graph.blocks) { samples.set(block,offset); offset += block.length; }
        graph.blocks.length = 0;
        slotMicrophoneSamples[id] = samples;
      } else if (!graph.capture) {
        const samples = new Float32Array(graph.time.fftSize);
        graph.time.getFloatTimeDomainData(samples);
        slotMicrophoneSamples[id] = samples.slice(-Math.round(this.context.sampleRate*DSP_ANALYSIS_INTERVAL_MS/1000));
      }
    }
    const microphoneFftAnalyser = this.microphoneFftAnalyser;
    if (this.microphoneEnabledRuntime && microphoneFftAnalyser) {
      if (this.microphoneFftData.length !== microphoneFftAnalyser.frequencyBinCount) {
        this.microphoneFftData = new Float32Array(microphoneFftAnalyser.frequencyBinCount);
      }
      microphoneFftAnalyser.getFloatFrequencyData(this.microphoneFftData);
      sourceFftBandsDb.microphone = this.fftBands(this.microphoneFftData, microphoneFftAnalyser.fftSize);
    }
    let cwtBandsDb: Float32Array<ArrayBuffer> | undefined;
    let sourceCwtBandsDb: DspAnalysisFrame['sourceCwtBandsDb'];
    const {analysis, mode, spectrumSource, layerSource} = this.parameters;
    const separateCwt = analysis === 'cwt' && mode === 'stripes' && layerSource === 'separate';
    const modeledCwt = analysis === 'cwt' && mode === 'stripes' && spectrumSource === 'modeled';
    const oscillatorCwt = separateCwt && !modeledCwt;
    if (analysis === 'cwt') {
      const alpha = this.cwtAveragingAlpha();
      if (separateCwt || modeledCwt) {
        sourceCwtBandsDb = Object.create(null) as NonNullable<DspAnalysisFrame['sourceCwtBandsDb']>;
        if (this.microphoneEnabledRuntime && this.microphoneGain) {
          this.microphoneCwtAnalyser ??= this.createCwtSourceAnalyser(this.microphoneGain);
          sourceCwtBandsDb.microphone = this.readCwtBands(this.microphoneCwtAnalyser, this.microphoneCwtSmoothed, alpha);
        }
        for (const [id, graph] of this.slotMics) {
          graph.cwt ??= {analyser:this.createCwtSourceAnalyser(graph.gain),smoothed:new Float32Array(DSP_BANDS).fill(-120)};
          sourceCwtBandsDb[id] = this.readCwtBands(graph.cwt.analyser,graph.cwt.smoothed,alpha);
        }
        if (oscillatorCwt) {
          for (const [id, voice] of this.voices) {
            voice.cwt ??= {
              analyser: this.createCwtSourceAnalyser(voice.gain),
              smoothed: new Float32Array(DSP_BANDS).fill(-120),
            };
            sourceCwtBandsDb[id] = this.readCwtBands(voice.cwt.analyser, voice.cwt.smoothed, alpha);
          }
        }
        this.cwtSmoothed.fill(-120);
      } else {
        cwtBandsDb = this.readCwtBands(this.cwtAnalyser!, this.cwtSmoothed, alpha);
      }
    } else {
      this.cwtSmoothed.fill(-120);
      this.previousAnalysisAt = 0;
    }
    if (!separateCwt && !modeledCwt) {
      this.microphoneCwtSmoothed.fill(-120);
      for (const graph of this.slotMics.values()) graph.cwt?.smoothed.fill(-120);
    }
    if (!oscillatorCwt) for (const voice of this.voices.values()) voice.cwt?.smoothed.fill(-120);
    let energy = 0;
    for (const sample of waveform) energy += sample * sample;
    const frame: DspAnalysisFrame = {
      sequence: ++this.sequence,
      timestamp: performance.now(),
      sampleRate: this.context.sampleRate,
      fftSize: this.analyser.fftSize,
      fftBinsDb,
      fftBandsDb,
      cwtBandsDb,
      sourceCwtBandsDb,
      sourceFftBandsDb,
      waveform,
      microphoneWaveform,
      microphoneSamples,
      slotMicrophoneSamples,
      rms: Math.sqrt(energy / Math.max(1, waveform.length)),
    };
    frame.analysisDurationMs = performance.now() - analysisStarted;
    this.latestFrame = frame;
    for (const listener of this.listeners) listener(frame);
  }

  private async installMicrophoneCapture() {
    if(!this.context||!this.microphoneGain||!('audioWorklet' in this.context)||typeof AudioWorkletNode==='undefined')return;
    try{
      await this.context.audioWorklet.addModule('/dsp-for-artists/microphone-capture-worklet.js');
      if(!this.microphoneGain)return;
      const capture=new AudioWorkletNode(this.context,'dsp-microphone-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      const sink=this.context.createGain();sink.gain.value=0;
      capture.port.onmessage=event=>{const value=event.data;if(value instanceof Float32Array&&value.length)this.microphoneBlocks.push(value);};
      this.microphoneGain.connect(capture);capture.connect(sink);sink.connect(this.context.destination);
      this.microphoneCapture=capture;this.microphoneCaptureSink=sink;
    }catch{ /* The analyser suffix remains a bounded compatibility fallback. */ }
  }

  private fftBands(bins: Float32Array<ArrayBuffer>,fftSize=this.analyser!.fftSize) {
    const output = new Float32Array(DSP_BANDS);
    const binHz = this.context!.sampleRate / fftSize;
    for (let index = 0; index < DSP_BANDS; index++) {
      const leftHz = index === 0 ? DSP_MIN_HZ : Math.sqrt(dspBandFrequency(index - 1) * dspBandFrequency(index));
      const rightHz = index === DSP_BANDS - 1 ? DSP_MAX_HZ : Math.sqrt(dspBandFrequency(index) * dspBandFrequency(index + 1));
      const left = Math.max(0, Math.floor(leftHz / binHz));
      const right = Math.min(bins.length - 1, Math.ceil(rightHz / binHz));
      let best = -120;
      for (let bin = left; bin <= right; bin++) if (Number.isFinite(bins[bin])) best = Math.max(best, bins[bin]);
      output[index] = best;
    }
    return output;
  }

  private createCwtSourceAnalyser(source: AudioNode) {
    const analyser = this.context!.createAnalyser();
    analyser.fftSize = this.cwtData.length;
    source.connect(analyser);
    return analyser;
  }

  private cwtAveragingAlpha() {
    const now = performance.now();
    const dt = this.previousAnalysisAt ? Math.min(0.5, Math.max(0.001, (now - this.previousAnalysisAt) / 1000)) : DSP_ANALYSIS_INTERVAL_MS / 1000;
    this.previousAnalysisAt = now;
    const averaging = this.parameters.cwtAverage / 1000;
    return averaging <= 0 ? 1 : 1 - Math.exp(-dt / averaging);
  }

  private readCwtBands(analyser: AnalyserNode, smoothed: Float32Array, alpha: number) {
    analyser.getFloatTimeDomainData(this.cwtData);
    const kernels = this.getCwtKernels();
    const output = new Float32Array(DSP_BANDS);
    const center = (this.cwtData.length / 2 - 1) | 0;
    for (let index = 0; index < DSP_BANDS; index++) {
      const kernel = kernels[index];
      let real = 0, imaginary = 0;
      for (let offset = -kernel.radius; offset <= kernel.radius; offset++) {
        const sample = this.cwtData[center + offset];
        const kernelIndex = offset + kernel.radius;
        real += sample * kernel.real[kernelIndex];
        imaginary += sample * kernel.imaginary[kernelIndex];
      }
      const db = Math.max(-120, 20 * Math.log10(Math.max(1e-6, Math.hypot(real, imaginary) * kernel.scale)));
      smoothed[index] = smoothed[index] <= -119 ? db : smoothed[index] + alpha * (db - smoothed[index]);
      output[index] = smoothed[index];
    }
    return output;
  }

  private getCwtKernels() {
    const key = `${this.context!.sampleRate}:${this.parameters.cwtCycles}`;
    if (this.cwtKernels && this.cwtKernelKey === key) return this.cwtKernels;
    this.cwtKernelKey = key;
    for (const voice of this.voices.values()) voice.cwt?.smoothed.fill(-120);
    this.cwtSmoothed.fill(-120);
    this.microphoneCwtSmoothed.fill(-120);
    for (const graph of this.slotMics.values()) graph.cwt?.smoothed.fill(-120);
    this.cwtKernels = Array.from({ length: DSP_BANDS }, (_, index) => {
      const frequency = dspBandFrequency(index);
      const sigma = this.parameters.cwtCycles / (2 * Math.PI * frequency);
      const radius = Math.min(8191, Math.ceil(3 * sigma * this.context!.sampleRate));
      const real = new Float32Array(2 * radius + 1);
      const imaginary = new Float32Array(2 * radius + 1);
      let weight = 0;
      for (let offset = -radius; offset <= radius; offset++) {
        const time = offset / this.context!.sampleRate;
        const envelope = Math.exp(-0.5 * (time / sigma) ** 2);
        const phase = 2 * Math.PI * frequency * time;
        real[offset + radius] = envelope * Math.cos(phase);
        imaginary[offset + radius] = envelope * Math.sin(phase);
        weight += envelope;
      }
      return { real, imaginary, radius, scale: 2 / weight };
    });
    return this.cwtKernels;
  }

  private setStatus(state: DspEngineStatus['state'], message: string) {
    this.status = { state, source: this.sourceStatus(), message };
    for (const listener of this.statusListeners) listener(this.status);
  }

  private sourceStatus():DspEngineStatus['source']{const oscillators=this.oscillatorConfigs.some(config=>config.generating&&config.analyzing),microphone=this.slotMics.size>0||(this.microphoneEnabledRuntime&&this.parameters.microphone.analyzing);if(oscillators&&microphone)return'mixed';return microphone?'microphone':'oscillator';}
  private sourceMessage(){const source=this.sourceStatus();return source==='mixed'?'Oscillators and microphone analyzing':source==='microphone'?'Microphone analyzing':'Oscillators analyzing';}
}
