param([Parameter(Mandatory)][string]$Config)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
$dir = Join-Path $c.dataRoot 'backups/postgresql'
$log = Join-Path $c.dataRoot ("system/logs/backup-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log")
Start-Transcript -Path $log
try {
    foreach ($db in $c.databases) {
        if ($db -notmatch '^[a-zA-Z0-9_]+$') { throw 'Invalid database name' }
        $final = Join-Path $dir ($db + '_' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump')
        $partial = "$final.partial"
        Invoke-Native (Join-Path $c.postgresBin 'pg_dump.exe') @('-w','-h',$c.host,'-p',"$($c.port)",'-U',$c.user,'-d',$db,'-Fc','-Z','1','--verbose','-f',$partial)
        Invoke-Native (Join-Path $c.postgresBin 'pg_restore.exe') @('--file=NUL',$partial)
        Move-Item -LiteralPath $partial -Destination $final
        Write-Host "Verified archive: $final"
    }
    # Retention is deliberately report-only until offsite backups and restore tests are established.
    Get-ChildItem -LiteralPath $dir -Filter '*.dump' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$c.retentionDays) | ForEach-Object { Write-Host "Retention candidate: $($_.FullName)" }
} finally { Stop-Transcript }
