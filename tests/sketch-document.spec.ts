import { expect, test } from '@playwright/test';
import { baseParameters, oscillator } from '../src/lib/dsp-for-artists/course';
import { waveDefaults } from '../src/lib/wave-interference/state';
import { createDspSketch, createWaveSketch, parseSketchDocument, sketchPath } from '../src/lib/sketches/document';

test('DSP document stores a full independent portable snapshot', () => {
  const parameters = structuredClone(baseParameters);
  parameters.oscillators = [{ ...oscillator('custom', 165), sourceVoiceKey: 'private-stream', sourceAmplitude: .2, sourceConfidence: .9 }];
  const document = createDspSketch(parameters, 'make-some-art');
  expect(Object.keys(document.parameters).sort()).toEqual(Object.keys(baseParameters).sort());
  expect(document.parameters.oscillators[0]).toEqual(oscillator('custom', 165));
  parameters.oscillators[0].frequency = 220;
  expect(document.parameters.oscillators[0].frequency).toBe(165);
  expect(parseSketchDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
  expect(sketchPath(document)).toBe('/lab/dsp-for-artists/make-some-art');
});

test('Wave document preserves instrument-specific settings', () => {
  const document = createWaveSketch({ ...waveDefaults, visualization: 'plane', blend: 'colorEdge', planeAngleOffset: 75 });
  expect(parseSketchDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
  expect(sketchPath(document)).toBe('/instruments/wave-interference');
});

test('sketch documents reject unknown versions, instruments and incomplete snapshots', () => {
  const document = createWaveSketch(waveDefaults);
  expect(() => parseSketchDocument({ ...document, schemaVersion: 2 })).toThrow();
  expect(() => parseSketchDocument({ ...document, instrument: 'unknown' })).toThrow();
  expect(() => parseSketchDocument({ ...document, parameters: {} })).toThrow();
  expect(() => parseSketchDocument(null)).toThrow();
  expect(() => parseSketchDocument({ ...createDspSketch(baseParameters, 'make-some-art'), lesson: 'unknown' })).toThrow();
});


test('DSP sketch preserves Electric Sea input configuration', () => {
  const document = createDspSketch(baseParameters, 'interference-patterns', { inputMode: 'electric-sea', electricSettings: { streamId: 'test-stream', baseMidiNote: 60, pitchSpanSemitones: 24, pitchMode: 'quantized', maximumVoices: 3 } });
  const restored = parseSketchDocument(JSON.parse(JSON.stringify(document)));
  expect(restored).toEqual(document);
  expect(document.input?.inputMode).toBe('electric-sea');
  expect(document.input?.electricSettings.streamId).toBe('test-stream');
});

test('gradual onset migrates legacy sketches and preserves an explicit sharp onset', () => {
  for (const document of [
    createWaveSketch({...waveDefaults, smoothOnset:false}),
    createDspSketch({...baseParameters, smoothOnset:false}, 'interference-patterns'),
  ]) {
    expect(parseSketchDocument(document).parameters.smoothOnset).toBe(false);
    const legacy = {...document, parameters: {...document.parameters} as Record<string, unknown>};
    delete legacy.parameters.smoothOnset;
    expect(parseSketchDocument(legacy).parameters.smoothOnset).toBe(true);
  }
});

test('plane resolution persists and defaults for older saved documents', () => {
  for (const document of [createWaveSketch({...waveDefaults,rasterResolution:720}),createDspSketch({...baseParameters,rasterResolution:540},'interference-patterns')]) {
    expect(parseSketchDocument(document).parameters.rasterResolution).toBe(document.parameters.rasterResolution);
    const legacy = {...document,parameters:{...document.parameters} as Record<string,unknown>};
    delete legacy.parameters.rasterResolution;
    expect(parseSketchDocument(legacy).parameters.rasterResolution).toBe(0);
  }
});
