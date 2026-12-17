export type WaveAudioVoice = { id: string; frequency: number; amplitude: number };

export class WaveAudioMonitor {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Map<string, { oscillator: OscillatorNode; gain: GainNode }>();
  private latest: WaveAudioVoice[] = [];
  async unmute() {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.context.destination);
    }
    await this.context.resume();
    this.update(this.latest);
    this.master!.gain.setTargetAtTime(.25, this.context.currentTime, .03);
  }
  mute() {
    if (this.context && this.master) this.master.gain.setTargetAtTime(0, this.context.currentTime, .02);
  }
  update(input: WaveAudioVoice[]) {
    this.latest = input.filter(v => Number.isFinite(v.frequency) && Number.isFinite(v.amplitude) && v.frequency >= 20 && v.frequency <= 20000).slice(0, 8);
    const context = this.context, master = this.master;
    if (!context || !master) return;
    const now = context.currentTime;
    const ids = new Set(this.latest.map(v => v.id));
    for (const [id, voice] of this.voices) {
      if (ids.has(id)) continue;
      voice.gain.gain.setTargetAtTime(0, now, .015);
      voice.oscillator.stop(now + .1);
      voice.oscillator.onended = () => { voice.oscillator.disconnect(); voice.gain.disconnect(); };
      this.voices.delete(id);
    }
    for (const source of this.latest) {
      let voice = this.voices.get(source.id);
      if (!voice) {
        const oscillator = context.createOscillator(), gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = source.frequency;
        gain.gain.value = 0;
        oscillator.connect(gain).connect(master);
        oscillator.start();
        voice = { oscillator, gain };
        this.voices.set(source.id, voice);
      }
      voice.oscillator.frequency.setTargetAtTime(source.frequency, now, .025);
      voice.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, source.amplitude)) / 8, now, .035);
    }
  }
  destroy() {
    const context = this.context;
    this.context = null;
    this.master = null;
    this.voices.clear();
    this.latest = [];
    if (context && context.state !== 'closed') void context.close();
  }
}
