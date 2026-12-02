export const referenceFieldMeters = 12;
export const pressureFieldWidthRange = { min: 1, max: 60 };
export const soundSpeedMetersPerSecond = 343;
export const pressureClockRate = .01;

export const pressureMotionPresets = {
  default: {pressurePitchMapping: 'proportional', pressureSpacing: 100, pressureSpeed: 1, pressureScale: 'reference', pressureFieldWidth: referenceFieldMeters},
  gallery: {pressurePitchMapping: 'compressed', pressureSpacing: 100, pressureSpeed: 100 * referenceFieldMeters / (15 * soundSpeedMetersPerSecond), pressureScale: 'reference', pressureFieldWidth: referenceFieldMeters},
  acoustic: {pressurePitchMapping: 'proportional', pressureSpacing: 100, pressureSpeed: 100, pressureScale: 'calibrated', pressureFieldWidth: referenceFieldMeters},
} as const;

export type PressureMotion = {
  pressurePitchMapping: 'proportional' | 'compressed';
  pressureSpacing: number;
  pressureSpeed: number;
  pressureScale: 'reference' | 'calibrated';
  pressureFieldWidth: number;
};

export function pressureWavelength(frequency: number, motion: PressureMotion) {
  const wavelength = motion.pressurePitchMapping === 'compressed'
    ? referenceFieldMeters / (3 + 33 * Math.log(Math.max(60, Math.min(6000, frequency)) / 60) / Math.log(100))
    : soundSpeedMetersPerSecond / frequency;
  return wavelength * motion.pressureSpacing / 100;
}


export function pressureVisualFrequency(frequency: number, motion: PressureMotion) {
  return soundSpeedMetersPerSecond * (motion.pressureSpeed / 100) / pressureWavelength(frequency, motion);
}
