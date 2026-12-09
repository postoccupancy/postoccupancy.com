import { expect, test } from '@playwright/test';
import { encodeSketchPayload, decodeSketchPayload, sketchUrl } from '../src/lib/sketches/codec';
import { decodeSketch, encodeSketch, baseParameters } from '../src/lib/dsp-for-artists/course';
import { decodeWaveState, encodeWaveState, waveDefaults } from '../src/lib/wave-interference/state';

const legacyEncode = (value: unknown) => btoa(encodeURIComponent(JSON.stringify(value)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

test('shared sketch codec preserves legacy bytes and Unicode', () => {
  const value = { name: '波 — café', frequency: 165, enabled: true };
  expect(encodeSketchPayload(value)).toBe(legacyEncode(value));
  expect(decodeSketchPayload(legacyEncode(value), 2000)).toEqual(value);
  expect(() => decodeSketchPayload('!', 2000)).toThrow();
  expect(() => decodeSketchPayload(legacyEncode(value), 1)).toThrow();
});

test('legacy DSP and Wave Interference sketch payloads remain compatible', () => {
  const dsp = { ...baseParameters, spectrumDisplayBands: 2 };
  expect(decodeSketch(legacyEncode({ schema: 2, spectrumDisplayBands: 2 }))).toMatchObject({ spectrumDisplayBands: 2 });
  expect(decodeSketch(encodeSketch(dsp))).toMatchObject({ spectrumDisplayBands: 2 });
  const wave = { ...waveDefaults, layers: 5, angleOffset: 37 };
  expect(encodeWaveState(wave)).toBe(legacyEncode(wave));
  expect(decodeWaveState(legacyEncode(wave))).toEqual(wave);
  expect(decodeWaveState('!')).toEqual(waveDefaults);
});

test('sketch URL replaces old sketch while retaining unrelated URL fields', () => {
  const url = new URL(sketchUrl('https://example.test/instrument?view=full&sketch=old#canvas', 'new'));
  expect(url.searchParams.getAll('sketch')).toEqual(['new']);
  expect(url.searchParams.get('view')).toBe('full');
  expect(url.hash).toBe('#canvas');
});
