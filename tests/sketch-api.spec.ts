import { test, expect, request } from '@playwright/test';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { createWaveSketch } from '../src/lib/sketches/document';
import { waveDefaults } from '../src/lib/wave-interference/state';

test('private sketch API enforces ownership and supports CRUD', async ({ baseURL }) => {
  test.skip(!process.env.DATABASE_URL, 'Requires migrated test database');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const ids = [randomUUID(), randomUUID()];
  const contexts: Awaited<ReturnType<typeof request.newContext>>[] = [];
  const origin = new URL(baseURL!).origin;
  const document = createWaveSketch(waveDefaults);
  try {
    for (const id of ids) {
      const email = id + '@example.test';
      await pool.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)', [id,'Sketch test',email]);
      const token = randomUUID();
      await pool.query('INSERT INTO "session" (id,token,user_id,expires_at) VALUES ($1,$2,$3,now()+interval \'1 hour\')', [randomUUID(),token,id]);
      // Better Auth signs its session cookie; obtain the signature using the configured test secret.
      const { createHmac } = await import('node:crypto');
      const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64');
      contexts.push(await request.newContext({ baseURL, extraHTTPHeaders: { Origin: origin, Cookie: 'better-auth.session_token=' + encodeURIComponent(token + '.' + signature) } }));
    }
    const [owner, other] = contexts;
    const anonymous = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: origin } });
    contexts.push(anonymous);
    expect((await anonymous.get('/api/sketches')).status()).toBe(401);
    const created = await owner.post('/api/sketches', { data: { name: 'Private sketch', document } });
    expect(created.status()).toBe(201);
    const row = await created.json();
    const path = '/api/sketches/' + row.id;
    expect((await owner.get(path)).status()).toBe(200);
    expect(await (await other.get('/api/sketches')).json()).toEqual([]);
    expect((await other.get(path)).status()).toBe(404);
    expect((await other.patch(path, { data: { name: 'Unauthorized' } })).status()).toBe(404);
    expect((await other.delete(path)).status()).toBe(404);
    expect((await owner.patch(path, { data: { name: 'Renamed' } })).status()).toBe(200);
    expect((await (await owner.get(path)).json()).name).toBe('Renamed');
    expect((await owner.post('/api/sketches', { data: { name: 'Invalid', document: {} } })).status()).toBe(400);
    expect((await owner.delete(path)).status()).toBe(204);
    expect((await owner.get(path)).status()).toBe(404);
  } finally {
    for (const context of contexts) await context.dispose();
    await pool.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [ids]);
    await pool.end();
  }
});
