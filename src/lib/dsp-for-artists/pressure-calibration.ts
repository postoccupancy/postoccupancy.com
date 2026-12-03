export const pressureCalibrationKey = 'dsp-pressure-presentation-calibration';

export function readPressureCalibration(): number | null {
  const value = Number(window.localStorage.getItem(pressureCalibrationKey));
  return Number.isFinite(value) && value > 0 ? value : null;
}
