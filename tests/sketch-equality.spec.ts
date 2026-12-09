import { expect, test } from '@playwright/test';
import { sketchFingerprint } from '../src/lib/sketches/equality';

test('saved sketch comparison ignores JSONB object key ordering', () => {
  const saved = { parameters: { frequency: 165, sources: [{ id: 'a', level: 1 }] }, input: 'manual' };
  const reordered = { input: 'manual', parameters: { sources: [{ level: 1, id: 'a' }], frequency: 165 } };
  expect(sketchFingerprint(saved)).toBe(sketchFingerprint(reordered));
  expect(sketchFingerprint({ ...reordered, input: 'electric-sea' })).not.toBe(sketchFingerprint(saved));
  expect(sketchFingerprint({ ...reordered, parameters: { ...reordered.parameters, frequency: 167 } })).not.toBe(sketchFingerprint(saved));
  expect(sketchFingerprint([1, 2])).not.toBe(sketchFingerprint([2, 1]));
});
