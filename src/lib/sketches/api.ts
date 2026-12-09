import 'server-only';
import { getAuth } from '@/lib/auth/server';
import { parseSketchDocument } from './document';

export class SketchRequestError extends Error {}
export const response = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function handleSketchRequest(request: Request, mutate: boolean, action: (userId: string) => Promise<Response>) {
  try {
    if (mutate && request.headers.get('origin') !== new URL(process.env.BETTER_AUTH_URL!).origin) return response({ error: 'Invalid origin' }, 403);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user.emailVerified) return response({ error: 'Authentication required' }, 401);
    return await action(session.user.id);
  } catch (error) {
    if (error instanceof SketchRequestError) return response({ error: error.message }, 400);
    console.error('Sketch request failed', error);
    return response({ error: 'Sketch request failed' }, 500);
  }
}
export function validId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
export async function readFields(request: Request, partial: boolean) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new SketchRequestError('Expected JSON');
  const reader = request.body?.getReader();
  if (!reader) throw new SketchRequestError('Missing body');
  const decoder = new TextDecoder();
  let raw = '', size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) { await reader.cancel(); throw new SketchRequestError('Sketch too large'); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } finally { reader.releaseLock(); }
  try {
    const input = JSON.parse(raw);
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['name','description','document'].includes(key))) throw new Error('Invalid fields');
    const fields: { name?: string; description?: string; document?: ReturnType<typeof parseSketchDocument> } = {};
    if (!partial || 'name' in input) {
      if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 120) throw new Error('Invalid name');
      fields.name = input.name.trim();
    }
    if (!partial || 'description' in input) {
      const description = input.description ?? '';
      if (typeof description !== 'string' || description.length > 2000) throw new Error('Invalid description');
      fields.description = description;
    }
    if (!partial || 'document' in input) fields.document = parseSketchDocument(input.document);
    if (!Object.keys(fields).length) throw new Error('Empty update');
    return fields;
  } catch { throw new SketchRequestError('Invalid sketch fields or document'); }
}
