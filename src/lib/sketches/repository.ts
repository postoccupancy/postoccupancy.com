import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { sketch } from '@/lib/db/schema';
import type { SketchDocument } from './document';

type Fields = { name: string; description: string; document: SketchDocument };
const owned = (userId: string, id: string) => and(eq(sketch.userId, userId), eq(sketch.id, id));
export async function listSketches(userId: string) {
  return getDb().select().from(sketch).where(eq(sketch.userId, userId)).orderBy(desc(sketch.updatedAt)).limit(100);
}
export async function createSketch(userId: string, fields: Fields) {
  const [row] = await getDb().insert(sketch).values({ ...fields, userId }).returning();
  return row;
}
export async function readSketch(userId: string, id: string) {
  const [row] = await getDb().select().from(sketch).where(owned(userId, id)).limit(1);
  return row;
}
export async function updateSketch(userId: string, id: string, fields: Partial<Fields>) {
  const [row] = await getDb().update(sketch).set({ ...fields, updatedAt: new Date() }).where(owned(userId, id)).returning();
  return row;
}
export async function deleteSketch(userId: string, id: string) {
  const [row] = await getDb().delete(sketch).where(owned(userId, id)).returning({ id: sketch.id });
  return row;
}
