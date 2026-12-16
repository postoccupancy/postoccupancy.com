param([Parameter(Mandatory)][string]$Config)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
@('backups/configuration','backups/postgresql','electric-sea/recordings','electric-sea/spool','electric-sea/streams','postoccupancy/education','postoccupancy/media','postoccupancy/products','postoccupancy/uploads','system/logs','system/manifests','system/tmp','weather-brain/datasets','weather-brain/exports','weather-brain/processed','weather-brain/raw') | ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $c.dataRoot $_) | Out-Null }
[Environment]::SetEnvironmentVariable('POSTOCCUPANCY_DATA_ROOT',$c.dataRoot,'Machine')
