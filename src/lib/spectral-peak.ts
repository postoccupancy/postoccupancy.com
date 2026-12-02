export function gaussianSpectralPeak(distance: number, width: number) {
  return Math.exp(-.5 * Math.pow(distance / width, 2));
}

export function waveFftPeak(frequency: number, peakHz: number) {
  const distance = Math.log(frequency / peakHz) / Math.log(100) * 63;
  return gaussianSpectralPeak(distance, 1.35);
}
