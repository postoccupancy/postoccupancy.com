import { parseSketchDocument, type SketchDocument } from './document';
export function takeOpenedSketch(expected: SketchDocument['instrument']): SketchDocument | null {
  try {
    const value = sessionStorage.getItem('postoccupancy:open-sketch');
    if (!value) return null;
    const document = parseSketchDocument(JSON.parse(value));
    if (document.instrument !== expected) return null;
    sessionStorage.removeItem('postoccupancy:open-sketch');
    return document;
  } catch { return null; }
}
