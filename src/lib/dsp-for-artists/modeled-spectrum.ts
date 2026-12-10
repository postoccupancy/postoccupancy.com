import { gaussianSpectralPeak, waveFftPeak } from '../spectral-peak';
import type { DspOscillator, DspParameters } from './course';
import { DSP_BANDS, dspBandFrequency } from './engine';



export function modelOscillatorPower(source: DspOscillator, analysis: DspParameters['analysis'], cycles: number, sampleRate: number) {
  const frequencies = Float64Array.from({length: DSP_BANDS}, (_, index) => dspBandFrequency(index));
  const output = new Float64Array(DSP_BANDS);
  const level = .35 * Math.pow(10, source.levelDb / 20);
  const limit = source.waveform === 'sine' ? 1 : Math.floor(sampleRate / (2 * source.frequency));
  for (let harmonic = 1; harmonic <= limit; harmonic++) {
    const hz = source.frequency * harmonic;
    if (hz >= sampleRate / 2) break;
    if ((source.waveform === 'square' || source.waveform === 'triangle') && harmonic % 2 === 0) continue;
    let amplitude = level;
    if (source.waveform === 'square') amplitude *= 4 / (Math.PI * harmonic);
    if (source.waveform === 'sawtooth') amplitude *= 2 / (Math.PI * harmonic);
    if (source.waveform === 'triangle') amplitude *= 8 / (Math.PI ** 2 * harmonic ** 2);
    // Approximate the oscillator's low-pass filter with a second-order response.
    const power = amplitude ** 2 / (1 + (hz / source.cutoff) ** 4);
    for (let band = 0; band < DSP_BANDS; band++) {
      const frequency = frequencies[band];
      const response = analysis === 'fft' ? waveFftPeak(frequency, hz)
        : gaussianSpectralPeak(cycles * (hz / frequency - 1), 1);
      output[band] += power * response ** 2;
    }
  }
  return output;
}

export function spectrumPowerToDb(power: number) {
  return 10 * Math.log10(Math.max(1e-12, power));
}
