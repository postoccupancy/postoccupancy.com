import { parseSketchDocument, type SketchDocument } from './document';
export function takeOpenedSketch(): SketchDocument | null {
  try {
    const value = sessionStorage.getItem('postoccupancy:open-sketch');
    if (!value) return null;
    sessionStorage.removeItem('postoccupancy:open-sketch');
    return parseSketchDocument(JSON.parse(value));
  } catch { return null; }
}
