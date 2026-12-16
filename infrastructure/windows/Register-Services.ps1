param([Parameter(Mandatory)][string]$Config,[Parameter(Mandatory)][string]$User,[switch]$Apply)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
foreach ($s in $c.services) {
    if (!(Test-Path -LiteralPath $s.execute) -or !(Test-Path -LiteralPath $s.workingDirectory)) { throw "Missing service paths: $($s.name)" }
    $name = "Post Occupancy - $($s.name)"
    Write-Host "Startup task: $name"
    if (!$Apply) { continue }
    $action = New-ScheduledTaskAction -Execute $s.execute -Argument $s.arguments -WorkingDirectory $s.workingDirectory
    $settings = New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    $cred = Get-Credential -UserName $User -Message "Windows account for $name"
    Register-ScheduledTask -TaskName $name -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -User $cred.UserName -Password ($cred.GetNetworkCredential().Password)
}
