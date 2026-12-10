import 'server-only';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

const globalDb = globalThis as typeof globalThis & { postoccupancyPool?: Pool };

export function getDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required for database operations.');
  const pool = globalDb.postoccupancyPool ??= new Pool({ connectionString, max: 5 });
  return drizzle(pool);
}
