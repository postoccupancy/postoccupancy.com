import { parseSketchDocument, type SketchDocument } from './document';
export type SavedSketch = { id: string; name: string; description: string; document: SketchDocument; updatedAt: string };
export function takeOpenedSketch(expected: SketchDocument['instrument']): SavedSketch | null {
  try {
    const value = sessionStorage.getItem('postoccupancy:open-sketch');
    if (!value) return null;
    const row = JSON.parse(value) as SavedSketch;
    const document = parseSketchDocument(row.document);
    if (document.instrument !== expected) return null;
    sessionStorage.removeItem('postoccupancy:open-sketch');
    if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
    return { ...row, document };
  } catch { return null; }
}
