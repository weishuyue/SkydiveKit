#Requires -Version 5.1
# Run in a trusted local PowerShell, e.g. .\scripts\start-deepseek.ps1 .\SkydiveKit.exe
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateNotNullOrEmpty()]
    [string] $ExePath
)

$ErrorActionPreference = 'Stop'
$path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ExePath)
if ($path -notmatch '^[A-Za-z]:[\\/]') { throw 'Use a local file path.' }
$exe = Get-Item -LiteralPath $path
if ($exe -isnot [System.IO.FileInfo] -or $exe.Name -notlike 'SkydiveKit*.exe') {
    throw 'Specify a trusted local SkydiveKit executable.'
}

$info = [System.Diagnostics.ProcessStartInfo]::new()
$info.FileName = $exe.FullName
$info.WorkingDirectory = $exe.DirectoryName
$info.UseShellExecute = $false

$buffer = [IntPtr]::Zero
$secret = Read-Host -AsSecureString -Prompt "DeepSeek API key for $($exe.FullName)"
try {
    if ($null -eq $secret -or $secret.Length -eq 0) { throw 'No key entered.' }
    $buffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    # Only the child's environment gets the key. Never set $env:DEEPSEEK_API_KEY.
    $info.EnvironmentVariables['DEEPSEEK_API_KEY'] = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($buffer)
    $app = [System.Diagnostics.Process]::Start($info)
    $app.Dispose()
} finally {
    # Release the managed string reference and zero the temporary native buffer.
    $info.EnvironmentVariables.Remove('DEEPSEEK_API_KEY')
    if ($buffer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($buffer) }
    if ($null -ne $secret) { $secret.Dispose() }
}
