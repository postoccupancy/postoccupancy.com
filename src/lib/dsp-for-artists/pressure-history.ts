import { onsetGain } from '../wave-onset';

export interface Emission {
  time: number;
  frequency: number;
  emittedHz: number;
  amplitude: number;
  waveform: OscillatorType;
  phase: number;
  phaseOffset: number;
  onsetTime: number;
  onsetDuration: number;
}

export class PressureHistory {
  private emissions: Emission[] = [];

  record(time: number, frequency: number, amplitude: number, waveform: OscillatorType, phaseOffset: number, emittedHz = frequency, onsetDuration = 0) {
    const previous = this.emissions.at(-1);
    if (previous && previous.frequency === frequency && previous.amplitude === amplitude &&
        previous.emittedHz === emittedHz && previous.waveform === waveform && previous.phaseOffset === phaseOffset && previous.onsetDuration === onsetDuration) return;
    const phase = previous
      ? previous.phase + 2 * Math.PI * previous.frequency * (time - previous.time) + phaseOffset - previous.phaseOffset
      : 2 * Math.PI * frequency * time + phaseOffset;
    const onsetTime = previous && previous.amplitude > 0 ? previous.onsetTime : time;
    this.emissions.push({time, frequency, amplitude, waveform, phase, phaseOffset, emittedHz, onsetTime, onsetDuration});
  }

  prune(before: number) {
    let first = 0;
    while (first + 1 < this.emissions.length && this.emissions[first + 1].time <= before) first++;
    if (first) this.emissions.splice(0, first);
  }

  snapshot(): readonly Emission[] { return this.emissions; }

  at(time: number) {
    let left = 0;
    let right = this.emissions.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (this.emissions[middle].time <= time) left = middle + 1;
      else right = middle;
    }
    return this.emissions[left - 1];
  }
}

/** Sample the emission's envelope at its exact propagation time, not at a lookup bucket. */
export function emissionAmplitude(emission: Emission, time: number) {
  return emission.amplitude * onsetGain(time - emission.onsetTime, emission.onsetDuration);
}
