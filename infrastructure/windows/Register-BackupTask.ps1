param([Parameter(Mandatory)][string]$Config,[Parameter(Mandatory)][string]$User)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
$path = (Resolve-Path -LiteralPath $Config).Path
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -File "' + "$PSScriptRoot/Backup-Postgres.ps1" + '" -Config "' + $path + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At 3am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew
$cred = Get-Credential -UserName $User -Message 'Windows task account (not PostgreSQL password)'
Register-ScheduledTask -TaskName 'Post Occupancy PostgreSQL Backup' -Action $action -Trigger $trigger -Settings $settings -User $cred.UserName -Password ($cred.GetNetworkCredential().Password)
