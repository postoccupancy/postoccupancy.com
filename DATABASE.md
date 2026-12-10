# Database foundation

Run on the feature branch with Docker Compose healthy. This source scaffold requires local dependency installation; package.json and package-lock.json must be committed together after installation.

```sh
npm install drizzle-orm pg server-only
npm install -D drizzle-kit @types/pg @next/env@16.3.6
node scripts/check-db.mjs
npm run typecheck
npm run lint
npm run build
```

Use the existing .env.local (merge DATABASE_URL from .env.example if missing). The check executes a read-only SQL query through Drizzle from the host, without printing credentials. The application database module is server-only and initializes lazily so public pages do not need a database connection during build. The pool is reused across development hot reloads.

Schema is intentionally empty until Better Auth generates its identity schema. After reviewing that schema, generate versioned SQL with npx drizzle-kit generate and apply locally with npx drizzle-kit migrate. Commit generated SQL and metadata together. Do not use push against production. Do not run migrations against an unverified DATABASE_URL.

No migration or auth table has been created yet. The scaffold has not been compiled or executed remotely; verify the local commands before committing dependency changes.
