export const referenceFieldMeters = 12;
export const pressureFieldWidthRange = { min: .25, max: 1200 };
export const soundSpeedMetersPerSecond = 343;
export const pressureClockRate = .01;

export const pressureMotionPresets = {
  default: {pressurePitchMapping: 'proportional', pressureSpeed: 1, pressureScale: 'reference', pressureFieldWidth: referenceFieldMeters},
  gallery: {pressurePitchMapping: 'compressed', pressureSpeed: 100 * referenceFieldMeters / (15 * soundSpeedMetersPerSecond), pressureScale: 'reference', pressureFieldWidth: referenceFieldMeters},
  acoustic: {pressurePitchMapping: 'proportional', pressureSpeed: 100, pressureScale: 'calibrated', pressureFieldWidth: referenceFieldMeters},
} as const;

export type PressureMotion = {
  pressurePitchMapping: 'proportional' | 'compressed';
  pressureSpeed: number;
  pressureScale: 'reference' | 'calibrated';
  pressureFieldWidth: number;
};

export function pressureWavelength(frequency: number, motion: PressureMotion) {
  const wavelength = motion.pressurePitchMapping === 'compressed'
    ? referenceFieldMeters / (3 + 33 * Math.log(Math.max(60, Math.min(6000, frequency)) / 60) / Math.log(100))
    : soundSpeedMetersPerSecond / frequency;
  return wavelength;
}


export function pressureVisualFrequency(frequency: number, motion: PressureMotion) {
  return soundSpeedMetersPerSecond * (motion.pressureSpeed / 100) / pressureWavelength(frequency, motion);
}

export const waveformIntervalRange = { min: 16, max: 5000 };

export function waveformIntervalMs(
  requested: number, frequency: number | undefined, motion: PressureMotion,
) {
  if (!frequency) return requested;
  const period = 1000 / pressureVisualFrequency(frequency, motion);
  return Math.max(1, Math.round(requested / period)) * period;
}
