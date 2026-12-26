#requires -Version 7.2
# Проверка перехода с базы ревью на зафиксированный HEAD, без изменения рабочего дерева.
$ErrorActionPreference = 'Stop'
if ($args.Count) { throw 'Параметры не принимаются.' }
if (!$IsWindows) { throw 'Используйте Windows, PowerShell 7 и подготовленную переносимую PostgreSQL 18.' }
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
foreach ($tool in 'pg_ctl.exe','initdb.exe') {
    if (!(Test-Path -LiteralPath (Join-Path $root ".local/postgres/pgsql/bin/$tool") -PathType Leaf)) {
        throw 'Подготовьте PostgreSQL по docs/DEPLOYMENT.md.'
    }
}
$previous = '7b6e79b9f053dbecdb2181e85079e34fb065457d'
$current = git -C $root rev-parse --verify HEAD
if ($LASTEXITCODE -or $current -notmatch '^[a-f0-9]{40}$') { throw 'Нет текущего коммита.' }
# Быстрый отказ до распаковки двух версий. LocalCluster снова проверит порт перед initdb.
$probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 45439)
try {
    $probe.ExclusiveAddressUse = $true
    $probe.Start(1)
} catch [Net.Sockets.SocketException] {
    throw 'Порт 127.0.0.1:45439 для репетиции обновления недоступен. Повторите запуск, когда он освободится.'
} finally { $probe.Dispose() }
$review = Join-Path $root '.local/review26'
$build = Join-Path $review ('upgrade-' + [Guid]::NewGuid().ToString('N').Substring(0,12))
$null = New-Item -ItemType Directory -Path $build
$dotnet = (Get-Command dotnet.exe -CommandType Application | Select-Object -First 1).Source

function Invoke-UpgradeDotNet([string]$Directory, [string[]]$Arguments) {
    $psi = [Diagnostics.ProcessStartInfo]::new($dotnet)
    $psi.WorkingDirectory = $Directory
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.Environment.Clear()
    foreach ($name in 'PATH','SystemRoot','TEMP','TMP','DOTNET_ROOT','PATHEXT','COMSPEC','LANG',
        'ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','ALLUSERSPROFILE','SystemDrive','WINDIR') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $psi.Environment[$name] = $value }
    }
    # Нужны уже установленные пакеты обеих версий. В NuGet.Config все внешние источники сняты.
    $packages = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget/packages' }
    $psi.Environment['NUGET_PACKAGES'] = $packages
    foreach ($name in 'HOME','USERPROFILE','LOCALAPPDATA','APPDATA','DOTNET_CLI_HOME') {
        $psi.Environment[$name] = $build
    }
    $psi.Environment['DOTNET_GENERATE_ASPNET_CERTIFICATE'] = 'false'
    $psi.Environment['DOTNET_CLI_TELEMETRY_OPTOUT'] = '1'
    $psi.Environment['DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE'] = 'true'
    $psi.Environment['DOTNET_PROCESSOR_COUNT'] = '2'
    foreach ($part in $Arguments) { $psi.ArgumentList.Add($part) }
    $runner = [Diagnostics.Process]::Start($psi)
    try {
        $runner.WaitForExit()
        if ($runner.ExitCode) { throw "Проверка обновления не прошла, код $($runner.ExitCode)." }
    } finally { $runner.Dispose() }
}

# Исходники обеих версий остаются в отдельных каталогах. В каждую добавляются только тестовые файлы.
foreach ($name in 'previous','candidate') {
    $revision = if ($name -eq 'previous') { $previous } else { $current }
    Write-Host "Сборка $revision"
    $folder = Join-Path $build $name
    $zip = Join-Path $build "$name.zip"
    git -C $root archive --format=zip "--output=$zip" $revision -- backend global.json tests/backend tests/load/NuGet.Config
    if ($LASTEXITCODE) { throw 'Оба коммита должны быть доступны локально.' }
    Expand-Archive -LiteralPath $zip -DestinationPath $folder
    $destination = Join-Path $folder 'tests/backend'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'UpgradeAccess.cs') -Destination $destination
    if ($name -eq 'previous') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Seed.cs') -Destination $destination
    } else {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'VerifyUpgrade.cs') -Destination $destination
        Copy-Item -LiteralPath (Join-Path $root 'tests/load/LocalCluster.cs') -Destination $destination
    }
    Invoke-UpgradeDotNet $folder @('restore','backend/EnixFit.slnx','-m:1','--locked-mode',
        '--configfile','tests/load/NuGet.Config')
    Invoke-UpgradeDotNet $folder @('build','backend/EnixFit.slnx','-m:1','--no-restore',
        '-p:UseSharedCompilation=false','-p:OpenApiGenerateDocuments=false')
}
Invoke-UpgradeDotNet $build @('candidate/tests/backend/bin/Debug/net10.0/EnixFit.Api.Tests.dll',
    '-method','EnixFit.Api.Tests.PostgresTests.VerifyReviewUpgrade')
$report = Join-Path $build 'upgrade.json'
$result = Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
if ($result.result -ne 'passed') { throw 'Нет успешного отчёта.' }
Write-Host "Проверка пройдена. Результат в $report"
