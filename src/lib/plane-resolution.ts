/** Raster pixels per side; 0 preserves the renderer's existing automatic sizing. */
export const planeResolutions = [360,540,720,1080,1440,2160] as const;
export const cpuPlaneResolutionLimit = 720;
export function validatePlaneResolution(value: unknown): number {
  return typeof value === 'number' && planeResolutions.some(size => size === value) ? value : 0;
}
export function cpuPlaneResolution(value: number): number {
  return Math.min(value || 360, cpuPlaneResolutionLimit);
}
