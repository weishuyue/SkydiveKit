# Use the CLI shipped with Harness Desktop. No connection to a daily profile.
[CmdletBinding()]
param(
    [ValidateSet('install','check','start','remove')]
    [string]$Action = 'check',
    [string]$HarnessDir = $env:DSH_DESKTOP_DIR
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $HarnessDir) { throw 'Supply -HarnessDir with your DeepSeek Harness installation folder.' }
$cli = Join-Path $HarnessDir 'resources\runtime\cli\bin\dsh.cmd'
$exe = Join-Path $root 'skydivekit.exe'
$bundle = Join-Path $root 'dsh-plugin-skydivekit-0.3.1.tgz'
$manifest = Join-Path $root 'SHA256SUMS.txt'
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) { throw 'Harness Desktop CLI not found.' }
function Confirm-SkydiveArtifact([string]$Path) {
    $name = Split-Path -Leaf $Path
    $hash = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    if (-not ((Get-Content -LiteralPath $manifest) -ccontains "$hash  $name")) { throw "Unexpected file hash for $name" }
    return $hash
}
$oldHome = $env:DSH_HOME
$oldExe = $env:SKYDIVEKIT_EXE
$oldHash = $env:SKYDIVEKIT_SHA256
$oldTelemetry = $env:DSH_TELEMETRY
try {
    $env:DSH_HOME = Join-Path $env:LOCALAPPDATA 'SkydiveKit\HarnessWeb'
    $env:DSH_TELEMETRY = '0'
    $version = & $cli --version
    if ($LASTEXITCODE -or "$version".Trim() -ne '0.2.2-rc.5') { throw 'This launcher was tested with Harness 0.2.2-rc.5. For other versions see the manual instructions.' }
    if ($Action -eq 'remove') {
        & $cli plugin --profile web remove dsh-plugin-skydivekit
        if ($LASTEXITCODE) { throw 'Removal failed.' }
    } else {
        $env:SKYDIVEKIT_EXE = $exe
        $env:SKYDIVEKIT_SHA256 = Confirm-SkydiveArtifact $exe
        $null = Confirm-SkydiveArtifact $bundle
        if ($Action -eq 'install') {
            if ($bundle -match '[%&|<>^]') { throw 'Use a simple folder name for this local archive.' }
            $source = 'file:' + $bundle.Replace('\','/')
            & $cli plugin --profile web add $source --offline --ignore-scripts
            if ($LASTEXITCODE) { throw 'Offline install failed.' }
        }
    }
    $config = & $cli web --dump-config
    if ($LASTEXITCODE) { throw 'Unable to inspect the isolated profile.' }
    $registered = ($config -join [Environment]::NewLine) -match 'name: [''"]?dsh-plugin-skydivekit\b'
    if ($registered -ne ($Action -ne 'remove')) { throw 'Registration mismatch. Check the Web profile or install the local bundle first.' }
    Write-Output "Harness $version | dsh-plugin-skydivekit registered = $registered"
    if ($Action -eq 'start') {
        Write-Output 'Keep the local address private. Type /skydive-task help in a new chat.'
        & $cli web --no-open --host 127.0.0.1 --port 0
    }
} finally {
    $env:DSH_HOME = $oldHome
    $env:SKYDIVEKIT_EXE = $oldExe
    $env:SKYDIVEKIT_SHA256 = $oldHash
    $env:DSH_TELEMETRY = $oldTelemetry
}
