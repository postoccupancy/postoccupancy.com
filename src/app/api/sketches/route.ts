import { handleSketchRequest, readFields, response } from '@/lib/sketches/api';
import { createSketch, listSketches } from '@/lib/sketches/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  return handleSketchRequest(request, false, async userId => response(await listSketches(userId)));
}
export function POST(request: Request) {
  return handleSketchRequest(request, true, async userId => {
    const fields = await readFields(request, false);
    return response(await createSketch(userId, { name: fields.name!, description: fields.description!, document: fields.document! }), 201);
  });
}
