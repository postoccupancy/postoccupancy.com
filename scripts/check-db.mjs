import nextEnv from '@next/env';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';

nextEnv.loadEnvConfig(process.cwd());
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing from local environment.');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  const db = drizzle(pool);
  const result = await db.execute(sql`select current_database() as database, current_user as role, current_setting('server_version') as version`);
  console.table(result.rows);
} finally {
  await pool.end();
}
