import { baseParameters, validateParameters, migrateLegacyMicrophone, lessonSlugs, type DspParameters, type LessonSlug } from '../dsp-for-artists/course';
import { validateWaveState, waveDefaults, type WaveState } from '../wave-interference/state';

import { defaultElectricSeaSettings, type ElectricSeaSettings } from '../dsp-for-artists/electric-sea-source';
export type DspSketchInput = { inputMode: 'manual' | 'electric-sea'; electricSettings: ElectricSeaSettings };
function parseInput(value: unknown, count: number): DspSketchInput {
  const input = value === undefined ? {} : record(value);
  const settings = input.electricSettings === undefined ? {} : record(input.electricSettings);
  const bounded = (v: unknown, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(127, v)) : fallback;
  return { inputMode: input.inputMode === 'electric-sea' ? 'electric-sea' : 'manual', electricSettings: { streamId: typeof settings.streamId === 'string' && settings.streamId.length <= 256 && settings.streamId ? settings.streamId : 'all', baseMidiNote: bounded(settings.baseMidiNote, defaultElectricSeaSettings.baseMidiNote), pitchSpanSemitones: bounded(settings.pitchSpanSemitones, defaultElectricSeaSettings.pitchSpanSemitones), pitchMode: settings.pitchMode === 'quantized' ? 'quantized' : 'continuous', maximumVoices: count } };
}

export const SKETCH_SCHEMA_VERSION = 1;
export type SketchDocument =
  | { schemaVersion: 1; instrument: 'dsp-for-artists'; lesson: LessonSlug; parameters: DspParameters; input?: DspSketchInput }
  | { schemaVersion: 1; instrument: 'wave-interference'; parameters: WaveState };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid sketch object');
  return value as Record<string, unknown>;
}

function requireFields(value: Record<string, unknown>, defaults: object) {
  for (const key of Object.keys(defaults)) {
    if ((key === 'smoothOnset' || key === 'rasterResolution') && !Object.prototype.hasOwnProperty.call(value, key)) continue; // Added after schema v1; older saves use the new default.
    if (!Object.prototype.hasOwnProperty.call(value, key)) throw new Error('Incomplete sketch snapshot: ' + key);
  }
}

export function createDspSketch(parameters: DspParameters, lesson: LessonSlug, input?: DspSketchInput): Extract<SketchDocument, { instrument: 'dsp-for-artists' }> {
  if (!lessonSlugs.includes(lesson)) throw new Error('Invalid sketch lesson');
  const validated = validateParameters(parameters);
  const snapshot = migrateLegacyMicrophone({ ...structuredClone(baseParameters), ...validated });
  // Environmental voice identities and measured amplitudes are runtime data, not artwork.
  snapshot.oscillators = snapshot.oscillators.map(slot => {
    const portable = { ...slot };
    delete portable.sourceVoiceKey;
    delete portable.sourceConfidence;
    delete portable.sourceAmplitude;
    return portable;
  });
  return { schemaVersion: 1, instrument: 'dsp-for-artists', lesson, parameters: snapshot, input: parseInput(input, snapshot.oscillators.length) };
}

export function createWaveSketch(parameters: WaveState): Extract<SketchDocument, { instrument: 'wave-interference' }> {
  return { schemaVersion: 1, instrument: 'wave-interference', parameters: validateWaveState(parameters) };
}

/** Validate persisted documents without silently accepting an unknown version or instrument. */
export function parseSketchDocument(input: unknown): SketchDocument {
  const document = record(input);
  if (document.schemaVersion !== SKETCH_SCHEMA_VERSION) throw new Error('Unsupported sketch schema version');
  const parameters = record(document.parameters);
  if (document.instrument === 'dsp-for-artists') {
    requireFields(parameters, baseParameters);
    if ('smoothOnset' in parameters && typeof parameters.smoothOnset !== 'boolean') throw new Error('Invalid onset setting');
    const validated = validateParameters(parameters);
    requireFields(record(validated), baseParameters);
    if (!Array.isArray(parameters.oscillators) || !parameters.microphone || typeof parameters.microphone !== 'object') throw new Error('Invalid DSP sources');
    return createDspSketch(validated as DspParameters, document.lesson as LessonSlug, parseInput(document.input, (validated.oscillators ?? []).length));
  }
  if (document.instrument === 'wave-interference') {
    requireFields(parameters, waveDefaults);
    return createWaveSketch(parameters as unknown as WaveState);
  }
  throw new Error('Unsupported sketch instrument');
}

export function sketchPath(document: SketchDocument): string {
  return document.instrument === 'dsp-for-artists'
    ? '/lab/dsp-for-artists/' + document.lesson
    : '/instruments/wave-interference';
}
