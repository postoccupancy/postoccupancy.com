/** Visual-only linear attack; does not change audio gain or carrier phase. */
export const visualOnsetSeconds = 1;
export function onsetGain(age: number, duration = visualOnsetSeconds) {
  if (age < 0) return 0;
  return duration > 0 ? Math.max(0, Math.min(1, age / duration)) : 1;
}
