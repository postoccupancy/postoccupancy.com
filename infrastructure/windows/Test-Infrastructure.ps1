param([Parameter(Mandatory)][string]$Config)
. "$PSScriptRoot/Common.ps1"
$c = Get-InfraConfig $Config
Get-Volume -DriveLetter C,([IO.Path]::GetPathRoot($c.dataRoot).Substring(0,1))
Get-Service '*postgres*'
Get-NetTCPConnection -State Listen | Where-Object LocalPort -in @(3000,3001,5432,8000,8025,1025)
$f = Join-Path $c.dataRoot ("system/tmp/" + [guid]::NewGuid() + ".txt")
try { Set-Content -LiteralPath $f -Value 'test'; if ((Get-Content -LiteralPath $f) -ne 'test') { throw 'Write test failed' } } finally { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f } }
Invoke-Native (Join-Path $c.postgresBin 'pg_isready.exe') @('-h',$c.host,'-p',"$($c.port)")
