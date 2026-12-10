import { handleSketchRequest, readFields, response, validId } from '@/lib/sketches/api';
import { readSketch, updateSketch, deleteSketch } from '@/lib/sketches/repository';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
const missing = () => response({ error: 'Sketch not found' }, 404);
export function GET(request: Request, context: Context) {
  return handleSketchRequest(request, false, async userId => {
    const { id } = await context.params;
    if (!validId(id)) return missing();
    const row = await readSketch(userId, id);
    return row ? response(row) : missing();
  });
}
export function PATCH(request: Request, context: Context) {
  return handleSketchRequest(request, true, async userId => {
    const { id } = await context.params;
    if (!validId(id)) return missing();
    const row = await updateSketch(userId, id, await readFields(request, true));
    return row ? response(row) : missing();
  });
}
export function DELETE(request: Request, context: Context) {
  return handleSketchRequest(request, true, async userId => {
    const { id } = await context.params;
    if (!validId(id)) return missing();
    return await deleteSketch(userId, id) ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }) : missing();
  });
}
