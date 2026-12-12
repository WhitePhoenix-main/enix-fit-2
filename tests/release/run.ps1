# Manual, isolated Stage 18 test only. No target URLs, passwords or connection switches.
$ErrorActionPreference = 'Stop'
if ($args.Count -ne 0) { throw 'No arguments accepted.' }
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$release = Join-Path $root 'tests/backend/bin/Release/net10.0'
if (!(Test-Path -LiteralPath (Join-Path $release 'EnixFit.Api.deps.json'))) {
    throw 'Blocked. A completed Release build of the test solution is required.'
}
$dotnet = (Get-Command dotnet -CommandType Application | Select-Object -First 1).Source
function Invoke-IsolatedRecoveryProcess([string[]]$Arguments) {
    $psi = [Diagnostics.ProcessStartInfo]::new($dotnet)
    $psi.WorkingDirectory = $root
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.Environment.Clear()
    foreach ($name in 'PATH','SystemRoot','TEMP','TMP','TMPDIR','DOTNET_ROOT','PATHEXT','COMSPEC','LANG',
        'ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','ALLUSERSPROFILE','SystemDrive','WINDIR') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $psi.Environment[$name] = $value }
    }
    $homeDir = Join-Path $PSScriptRoot 'obj/isolated-home'
    New-Item -ItemType Directory -Force -Path $homeDir | Out-Null
    foreach ($name in 'HOME','USERPROFILE','LOCALAPPDATA','APPDATA','DOTNET_CLI_HOME') {
        $psi.Environment[$name] = $homeDir
    }
    $psi.Environment['DOTNET_CLI_TELEMETRY_OPTOUT'] = '1'
    $psi.Environment['DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE'] = 'true'
    $psi.Environment['DOTNET_GENERATE_ASPNET_CERTIFICATE'] = 'false'
    $psi.Environment['DOTNET_PROCESSOR_COUNT'] = '2'
    foreach ($arg in $Arguments) { $psi.ArgumentList.Add($arg) }
    $runner = [Diagnostics.Process]::Start($psi)
    try {
        $runner.WaitForExit()
        if ($runner.ExitCode -ne 0) { throw "Stage 18 process returned $($runner.ExitCode)" }
    } finally { $runner.Dispose() }
}
$project = Join-Path $PSScriptRoot 'EnixFit.ReleaseDrill.csproj'
Invoke-IsolatedRecoveryProcess @('restore', $project, '--configfile', (Join-Path $PSScriptRoot '../load/NuGet.Config'))
Invoke-IsolatedRecoveryProcess @('build', $project, '-c','Release','--no-restore','-m:1','-p:UseSharedCompilation=false')
Invoke-IsolatedRecoveryProcess @((Join-Path $PSScriptRoot 'bin/Release/net10.0/EnixFit.ReleaseDrill.dll'))
