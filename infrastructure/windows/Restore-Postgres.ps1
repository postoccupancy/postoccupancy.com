param([Parameter(Mandatory)][string]$Config,[Parameter(Mandatory)][string]$Archive)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
if (!(Test-Path -LiteralPath $Archive -PathType Leaf)) { throw 'Archive missing' }
$db = 'restore_test_' + (Get-Date -Format 'yyyyMMddHHmmss')
$a = @('-w','-h',$c.host,'-p',"$($c.port)",'-U',$c.user)
Invoke-Native (Join-Path $c.postgresBin 'createdb.exe') ($a + @($db))
Write-Host "Restoring to new database $db; retained for inspection even on failure."
Invoke-Native (Join-Path $c.postgresBin 'pg_restore.exe') ($a + @('--exit-on-error','--verbose','-d',$db,$Archive))
