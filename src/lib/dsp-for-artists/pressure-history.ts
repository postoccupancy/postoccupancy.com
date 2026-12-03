interface Emission {
  time: number;
  frequency: number;
  emittedHz: number;
  amplitude: number;
  waveform: OscillatorType;
  phase: number;
  phaseOffset: number;
}

export class PressureHistory {
  private emissions: Emission[] = [];

  record(time: number, frequency: number, amplitude: number, waveform: OscillatorType, phaseOffset: number, emittedHz = frequency) {
    const previous = this.emissions.at(-1);
    if (previous && previous.frequency === frequency && previous.amplitude === amplitude &&
        previous.emittedHz === emittedHz && previous.waveform === waveform && previous.phaseOffset === phaseOffset) return;
    const phase = previous
      ? previous.phase + 2 * Math.PI * previous.frequency * (time - previous.time) + phaseOffset - previous.phaseOffset
      : 2 * Math.PI * frequency * time + phaseOffset;
    this.emissions.push({time, frequency, amplitude, waveform, phase, phaseOffset, emittedHz});
  }

  prune(before: number) {
    let first = 0;
    while (first + 1 < this.emissions.length && this.emissions[first + 1].time <= before) first++;
    if (first) this.emissions.splice(0, first);
  }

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
