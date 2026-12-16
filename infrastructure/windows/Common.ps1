$ErrorActionPreference = 'Stop'
function Get-InfraConfig($Path) {
    $c = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
    $root = [IO.Path]::GetPathRoot($c.dataRoot)
    $v = Get-Volume -DriveLetter $root.Substring(0,1)
    if ($v.FileSystemLabel -ne $c.volumeLabel -or $v.FileSystem -ne 'NTFS') { throw 'Unexpected storage volume' }
    return $c
}
function Invoke-Native($Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed: $LASTEXITCODE" }
}
