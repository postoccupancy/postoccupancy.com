import { baseParameters, validateParameters, migrateLegacyMicrophone, lessonSlugs, type DspParameters, type LessonSlug } from '../dsp-for-artists/course';
import { validateWaveState, waveDefaults, type WaveState } from '../wave-interference/state';

export const SKETCH_SCHEMA_VERSION = 1;
export type SketchDocument =
  | { schemaVersion: 1; instrument: 'dsp-for-artists'; lesson: LessonSlug; parameters: DspParameters }
  | { schemaVersion: 1; instrument: 'wave-interference'; parameters: WaveState };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid sketch object');
  return value as Record<string, unknown>;
}

function requireFields(value: Record<string, unknown>, defaults: object) {
  for (const key of Object.keys(defaults)) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) throw new Error('Incomplete sketch snapshot: ' + key);
  }
}

export function createDspSketch(parameters: DspParameters, lesson: LessonSlug): Extract<SketchDocument, { instrument: 'dsp-for-artists' }> {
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
  return { schemaVersion: 1, instrument: 'dsp-for-artists', lesson, parameters: snapshot };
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
    const validated = validateParameters(parameters);
    requireFields(record(validated), baseParameters);
    if (!Array.isArray(parameters.oscillators) || !parameters.microphone || typeof parameters.microphone !== 'object') throw new Error('Invalid DSP sources');
    return createDspSketch(validated as DspParameters, document.lesson as LessonSlug);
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
