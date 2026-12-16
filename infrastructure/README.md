# Windows self-hosting

Run from infrastructure/windows in an elevated PowerShell session. Copy config.example.json to config.local.json and review paths. Run Initialize-Storage.ps1 and Test-Infrastructure.ps1 with -Config .\config.local.json.

For unattended PostgreSQL access create %APPDATA%\postgresql\pgpass.conf under the actual task account, restrict access to that account and administrators, and enter localhost:5432:*:postgres:<password> (escape colons and backslashes with backslashes). Never commit credentials. Backup-Postgres.ps1 uses -w and fails rather than prompting. Run it manually before registering the nightly task. Archives are written as .partial until verified; retention is report-only. Keep an independent offsite copy.

Restore-Postgres.ps1 -Config .\config.local.json -Archive <absolute archive path> creates a new restore_test database; it never overwrites production. Check SSD free space first (allow at least 25 GiB for the current database and index rebuilds). Inspect restored tables and remove the test database manually when satisfied. Archive verification is not a restore test.

Register-BackupTask.ps1 -Config .\config.local.json -User PC1 prompts for Windows credentials. Register-Services.ps1 defaults to preview; do not apply until existing interactive tasks and port conflicts have been reviewed. The example only includes Weather Brain; correct its working directory to the server subdirectory and configure Next.js and Electric Sea after confirming production launch commands. No live database migration is performed.
