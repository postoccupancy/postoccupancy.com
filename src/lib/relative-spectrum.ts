const powerFloor = 1e-12;

export function relativeSpectrum(db: ArrayLike<number>, frequencies: ArrayLike<number>) {
  const output = new Float32Array(frequencies.length);
  const powers = Float64Array.from(frequencies, (_, index) => {
    const value = db[index];
    return Math.pow(10, (Number.isFinite(value) ? value : -120) / 10);
  });
  const neighbors: number[] = [];
  let peak = 0;
  for (let index = 0; index < frequencies.length; index++) {
    neighbors.length = 0;
    for (let other = 0; other < frequencies.length; other++) {
      if (Math.abs(Math.log2(frequencies[other] / frequencies[index])) <= .5) {
        neighbors.push(powers[other]);
      }
    }
    neighbors.sort((a, b) => a - b);
    const middle = neighbors.length >> 1;
    const median = neighbors.length % 2
      ? neighbors[middle]
      : (neighbors[middle - 1] + neighbors[middle]) / 2;
    const value = Math.max(0, Math.log2(Math.max(powers[index] / Math.max(median, powerFloor), powerFloor)));
    output[index] = value;
    peak = Math.max(peak, value);
  }
  if (peak > 0) {
    for (let index = 0; index < output.length; index++) output[index] /= peak;
  }
  return output;
}
