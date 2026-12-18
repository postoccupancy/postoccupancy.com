/** Visual-only linear attack; does not change audio gain or carrier phase. */
export const visualOnsetSeconds = 1;
export function onsetGain(age: number, duration = visualOnsetSeconds) {
  if (age < 0) return 0;
  return duration > 0 ? Math.max(0, Math.min(1, age / duration)) : 1;
}

/** Retained histories emit nothing after release, even with positive exposure. */
export function emittedWaveGain(active: boolean, smooth: boolean, age: number, duration = visualOnsetSeconds) {
  return !active ? 0 : smooth ? onsetGain(age, duration) : 1;
}

/** Apply exposure before the emitted attack, not as a post-attack amplitude floor. */
export function exposedOnsetAmplitude(amplitude: number, gain: number, exposure: number) {
  return Math.max(0, Math.min(gain, amplitude + exposure * gain));
}

/** Preserve the fully developed edge tone, fading toward the silent background. */
export function onsetEdgeTone(tone: number, gain: number) {
  return 1 - (1 - tone) * gain;
}

export function onsetDomainColor(color: number, gain: number) {
  if (gain >= 1) return color;
  return (Math.round(5 + ((color >> 16) - 5) * gain) << 16) |
    (Math.round(9 + ((color >> 8 & 255) - 9) * gain) << 8) |
    Math.round(25 + ((color & 255) - 25) * gain);
}
