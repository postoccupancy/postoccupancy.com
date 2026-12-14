# Post Occupancy architecture

Status: working architecture, hosting direction revised 2026-12-14. This document records agreed direction and proposed implementation details; it does not claim that the new services exist.

## Product and boundaries

Post Occupancy is a public research, education and creative practice with a commercial Post Occupancy Evaluation (POE) product: a customizable secure portal, IoT hardware, managed cloud infrastructure, private analytics and organizational accounts. The public site includes DSP courses, interactive playgrounds, live performance and spectral tools, a creative workspace with private saved sketches and explicit gallery publication, a storefront and data sharing. A data marketplace is exploratory, not a prerequisite. Passable is a separate potential client application for coworking membership, artist marketplace, gallery, storefront and workshops; reuse engineering patterns, not production identities or databases.

| Domain | Repository | Runtime / responsibility |
| --- | --- | --- |
| Acquisition (Resident Frequency) | indoor-sky, electric-sky | ESP32 firmware |
| Distribution (Electric Sea) | electric-sea | Pi Node.js hub, WSS via Cloudflare Tunnel; independently deployed Node.js relay on the Windows PC initially |
| Analysis (Weather Brain) | weather-brain | Local PC FastAPI, PostgreSQL, private RAG over authorized data snapshots |
| Application | postoccupancy.com | Next.js, Better Auth, POE, learning, creative tools, storefront UI |
| Commerce | postoccupancy-commerce (proposed) | Medusa, Stripe, merchant administration |

The hub and relay belong in electric-sea, with separate entry points, deployment artifacts and shared protocol code where useful. Proposed eventual layout: apps/hub, apps/relay, packages/protocol, packages/client. Audit that repository before moving existing files. The relay must scale and deploy independently of Next.js. Browser clients consume WSS directly; Next.js authorizes access, not the high-frequency data path. Preserve direct LAN operation for offline installations. Target 100–250 Hz streams; measure throughput, latency, fan-out and slow-client backpressure. Horizontal scaling requires explicit routing or shared stream state.

## Repository audit (branch baseline)

Source inspection: package.json, package-lock.json (root), next.config.ts, tsconfig.json, .nvmrc, README.md, .gitignore, .env.example, playwright.config.ts, src/app/layout.tsx, providers.tsx, page.tsx, src/layouts/docs/shell.tsx (first 65 lines), src/components/signals/router-provider.tsx, src/lib/signals/router-url.ts, src/app/lab/dsp-for-artists/page.tsx, src/lib/dsp-for-artists/course.ts (first 65 lines).

- Node 22.x, .nvmrc 22.22.2; npm lockfile v3; Next 16.3.6, React 19.3.0, MUI 9.4.0, TypeScript strict mode, @/* alias. App Router and MDX already configured.
- No output: export in next.config.ts. Existing npm build and next start scripts already support runtime deployment. No conversion is inherently necessary. Actual hosted deployment settings and build output remain unverified.
- Preserve port 3001 (Grafana uses 3000 per README). Playwright production server uses 3100; verify duplicate port flags in its command when running baseline.
- Root layout is a server component with MUI AppRouterCacheProvider. Client Providers wraps theme, shared RouterProvider and SettingsProvider. DocsShell is client-side and has presentation route exceptions. Add account controls without remounting the router or disrupting presentation windows. Avoid global server session reads that unnecessarily make public routes dynamic.
- RouterProvider opens a shared browser connection; default wss://rf.postoccupancy.com, NEXT_PUBLIC_SIGNAL_ROUTER_URL build-time override and localStorage LAN override. Existing protocol includes outbound control messages and binary PCM per README; relay cannot be assumed to be read-only or a transparent multi-tenant proxy. Private streams need explicit subscription and command authorization; current public demo is not a security boundary.
- DSP course has stable lesson slugs and typed DspParameters; sandbox already supports shareable sketch links per course text. Reuse existing serialization after inspecting implementation; persist versioned validated settings, not transient audio buffers, device credentials or raw microphone data. Restore with audio/automation safe defaults.
- No auth/database dependencies in manifest. Dockerfile and compose.yaml absent at those exact paths. .env.example contains only public router URL. .gitignore excludes .env* except example and /docs/; keep architecture at repository root rather than silently overriding that exclusion.
- Existing checks: lint, typecheck, build, Playwright. README describes mocked WebSocket/audio/MIDI tests and offline workflows. No tests executed in this audit; no exhaustive route inventory or dependency/security scan performed.

## Architectural decisions

1. **Runtime:** self-hostable Next.js App Router on Node; no Hono or separate general API repository. Public content remains statically generated where practical; private pages and route handlers use runtime. Keep domain logic separate from framework adapters.
2. **Identity:** Better Auth with PostgreSQL, proposed Drizzle adapter and versioned migrations. No Supabase. Email verification/recovery, secure HTTP-only cookies, trusted origins, rate limiting and secret management. OAuth optional later. Server validates sessions and authorization for every protected operation; UI visibility is not authorization.
3. **Data:** reuse native PostgreSQL 17 on the Windows PC initially, with separate production databases and least-privilege roles for Post Occupancy and Medusa; preserve Weather Brain and isolate development. PostgreSQL RLS is native and optional defense in depth; if used, set verified identity/tenant context transaction-locally and test pooled connections and role bypass. Never expose database credentials to browser.
4. **Tenancy:** Better Auth organization plugin is proposed for memberships/invitations. Personal resources belong to users; buildings, spaces, devices and evaluations belong to organizations. Scope all queries and mutations to verified membership and resource permissions; deny by default. Residents, managers and administrators have distinct capabilities; unit-level access requires additional resource policy. Test cross-tenant ID substitution and membership revocation.
5. **Streaming:** independent Electric Sea relay service. Public demo and private deployments must be explicitly separated. Use short-lived scoped credentials issued by application server, validated by relay, with deployment identity, expiry, subscription and command scopes; design revocation/reconnect and origin checks. Never trust client-supplied tenant IDs. Authenticate upstream hubs. Keep existing offline mode functional without granting access to private cloud resources.
6. **Commerce:** Medusa selected, Stripe proposed. Separate backend and merchant admin; secure mapping between Better Auth users and Medusa customers, no duplicate user-facing login. Payment webhooks verified and idempotent; entitlement granted only after authoritative payment/enrollment state. Free courses/data, optional payments, custom quotes and physical products may use different workflows. No multi-vendor implementation initially.
7. **POE:** distinguish monitoring from evaluation: observations, occupant reports, investigations, interventions and verification. Home Assistant remains automation engine; private gateway and server-side credentials, read-only first, explicit command allowlists and audit trail later. Private AI inference uses authorized snapshots; enforce tenant boundaries at retrieval and output. No automatic publication of building data; explicit consent, licensing and privacy review before sharing. Safety-critical controls must not depend on cloud availability.
8. **Development:** hybrid default: native Next.js hot reload plus Docker Compose PostgreSQL and Mailpit. Production Dockerfile and optional full-container profile later. Use pinned compatible versions, persistent volumes, health checks, loopback-only development ports, documented environment variables, migration commands and backup/restore guidance. No production secrets or data in local fixtures.
9. **Hosting:** native Windows production services on the Weather Brain PC initially, with existing Cloudflare Tunnel ingress and Tailscale administration. Keep the Pi hub independent; deploy the relay separately on the PC. Keep PostgreSQL on the internal SSD; use the external NTFS HDD for backups and archives, with encrypted offsite copies. No paid hosting required initially; migrate individual services when availability or measured capacity warrants it. See SELF_HOSTING.md.

## Implementation sequence and acceptance gates

- Foundation: record architecture (this commit); add Compose PostgreSQL/Mailpit, env example and setup instructions; preserve native port 3001. Verify fresh start, restart persistence and health.
- Runtime: baseline npm ci, lint, typecheck, build, start and Playwright; inspect route rendering and deploy configuration. Preserve existing DSP, presentation, router, MIDI and offline behavior.
- Database/auth: Drizzle migrations, Better Auth endpoints, registration, verification, login/logout/recovery and minimal MUI account UI. Validate unauthenticated denial, session expiry, cookie settings and no secrets in client bundle.
- First vertical slice: DSP lesson progress and private saved sketches with stable lesson IDs, versioned payloads, ownership checks and explicit save/restore. Public lessons remain accessible without login. Gallery publication separate and opt-in.
- Organizations: membership and tenant-isolation tests before private sensor data. Then private monitoring, POE workflows and Home Assistant read-only integration.
- Commerce: separate Medusa service and identity integration; then catalog, payments and entitlements. Data catalog and potential marketplace follow demonstrated demand.

## Open questions / limitations

Actual DigitalOcean/Vercel deployment configuration, current Electric Sea relay implementation, full source tree, sketch serialization, existing CI and local test results still require verification. Database versions, local port mappings other than existing Next ports, email provider, exact schemas and Medusa resource sizing remain implementation decisions. This documentation-only change does not install dependencies, change runtime behavior, provision services or modify other repositories.
