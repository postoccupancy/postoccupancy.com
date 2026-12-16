# Self-hosted infrastructure — implementation plan

Status: approved scope, implementation pending. No live machine changes are implied.

## Baseline and boundaries

Windows 11 Pro, i7-7700 (4 cores/8 threads), 31.9 GB RAM (16.9 GB free at idle), GTX 1060 6 GB, 256 GB internal SSD (62.3 GB free), 2 TB external WD HDD awaiting NTFS formatting. Measured upload 938.10 Mbps, download 535.95 Mbps. Native PostgreSQL 17, Cloudflared and Tailscale automatic services; Weather Brain scheduled task running. Node 24 installed; application and CI target Node 22. Existing weather-brain tunnel publishes api.postoccupancy.com to localhost:8000; resident-frequency tunnel remains on Pi. These are operator-reported observations, not live verification.

## Target topology

- C:\\PostOccupancy: isolated production releases, configuration and logs; exact path to confirm. Development checkout remains separate.
- Native PostgreSQL on SSD: postoccupancy_prod and later medusa_prod; separate staging database, migration owner and restricted runtime roles. Audit existing grants, pg_hba.conf, firewall and remote dependencies before changes. Never expose PostgreSQL publicly.
- S:\\PostOccupancy: proposed external NTFS volume for backup staging and archives; verify drive identity, health, permissions and stable letter before writing. Do not move active database. Encrypted offsite copies required before external user onboarding.
- Next.js production 3100 loopback, development 3001 unchanged. Staging hostname first, restricted by Cloudflare Access; separate staging credentials and database. Existing Vercel DNS remains until explicit cutover.
- Relay 8081 proposed, independent Node service in electric-sea; authenticated Pi upstream, scoped subscriptions, backpressure, reconnect and load tests under Ollama activity. Preserve existing Pi route.
- Medusa 9000 proposed, separate database and service; admin restricted; expose only necessary storefront/webhook endpoints. Redis private if needed.
- Weather Brain 8000, Ollama 11434 and existing tunnel routes unchanged. Ports subject to availability checks.

## Work packages and acceptance gates

1. Architecture and operational inventory: record current versions, ports, task startup identity and triggers, database access, disk health, Windows patch status. No secrets in repository or logs.
2. Production layout and environment template: explicit HTTPS origin, unique auth secret, SMTP TLS, separate staging and production config, ACLs for dedicated non-admin service account. Pin tested Node 22 runtime without replacing existing Node 24.
3. Database provisioning: review existing roles and backup first; create isolated databases and migration/runtime roles, explicit grants including future tables/sequences; test cross-database denial and migration using separate credentials. No changes to Weather Brain without approval.
4. Deployment and rollback PowerShell: approved commit only, isolated release directory, npm ci/build, pre-migration backup, migration gate, stop/switch/start, health check and rollback. Schema changes require compatible rollback or explicit recovery plan; never blindly restore over live writes.
5. Windows startup task: dedicated least-privilege identity, run without interactive login, restart on failure, bounded logs; verify reboot and dependency recovery. Preserve Weather Brain task.
6. Backup scheduler: pg_dump custom format, roles/config recovery plan, timestamped files, retention and disk checks, encrypted offsite copy; restore into isolated test database and verify. Fail closed if expected external volume absent; no automatic destructive cleanup outside backup directory.
7. Health and logging: liveness/readiness without sensitive data, DB connectivity, disk and backup age, external HTTPS probe, log rotation and alerts. Test PC/network outage recovery.
8. Cloudflare staging: add staging.postoccupancy.com to existing weather-brain tunnel after local service is healthy; restrict access; verify TLS, forwarded headers, cookie security, no caching of private routes, rate limits. Do not alter existing routes.
9. Transactional email: select SMTP provider, configure SPF/DKIM/DMARC as appropriate, test verification/reset and delivery; no Mailpit in production.
10. Acceptance and DNS cutover: full CI, account lifecycle, sketch isolation, backup restore, reboot, security review, staging acceptance; explicitly approve DNS switch and rollback plan. Keep existing Vercel deployment available; avoid divergent writes after cutover.

## Follow-on

Medusa, Electric Sea relay, educational platform, multi-tenant POE and Home Assistant remain separate implementation phases. Reuse deployment pattern; benchmark CPU/event-loop jitter, upload and storage under realistic concurrent load. Do not attach unrestricted public-repository self-hosted CI runner to production PC.

## Current blockers

No remote shell access through GitHub; operator must perform machine-side steps. External disk formatting and diagnostic, database/firewall audit, service identity, SMTP provider, offsite backup destination and actual port availability remain pending. No live credentials, DNS, databases or services changed by this branch initialization.
