#requires -Version 7.2
# Локальная собранная версия под Windows. Никаких внешних адресов и параметров подключения.
[CmdletBinding(DefaultParameterSetName = 'Run')]
param(
    [Parameter(ParameterSetName = 'Check')][switch]$Check,
    [Parameter(ParameterSetName = 'WebKit')][switch]$WebKit,
    [Parameter(ParameterSetName = 'Stop')][switch]$Stop
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Для этого способа запуска нужны Windows и переносимая PostgreSQL.' }
$root = (Resolve-Path -LiteralPath (Split-Path $PSScriptRoot)).Path
$folder = Join-Path $root '.local/review26'
$data = Join-Path $folder '.local/data'
$control = Join-Path $root '.local/postgres/pgsql/bin/pg_ctl.exe'
$apiDir = Join-Path $root 'backend/EnixFit.Api'
$api = Join-Path $apiDir 'bin/Debug/net10.0/EnixFit.Api.dll'
$web = Join-Path $root 'apps/web'
$next = Join-Path $root 'node_modules/next/dist/bin/next'
$photos = Join-Path $PSScriptRoot 'photos.ps1'
$hostUrl = 'http://127.0.0.1:3000'
$apiUrl = 'http://127.0.0.1:5080'

# Именованное событие действует только в сеансе Windows. PID из файлов для остановки не используем.
$key = [Text.Encoding]::UTF8.GetBytes($root.ToUpperInvariant())
$eventName = 'Local\EnixFitReview-' + [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($key))
if ($Stop) {
    $request = $null
    if (![Threading.EventWaitHandle]::TryOpenExisting($eventName, [ref]$request)) {
        Write-Host 'Стенд из этой папки не запущен через review.ps1.'
        return
    }
    try { $null = $request.Set() } finally { $request.Dispose() }
    Write-Host 'Стенду передан запрос на остановку.'
    return
}

foreach ($file in $control, $api, $next, (Join-Path $web '.next/BUILD_ID'),
        (Join-Path $web 'public/offline-app.html'), (Join-Path $web 'public/shell-assets.js'),
        (Join-Path $root '.local/photos/rclone-v1.76.1-windows-amd64/rclone.exe')) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "Нет $file. Подготовьте зависимости и сборку по docs/DEPLOYMENT.md."
    }
}
$manifest = Get-Content -LiteralPath (Join-Path $web '.next/routes-manifest.json') -Raw | ConvertFrom-Json
$rewrites = $manifest.rewrites
if ($rewrites.beforeFiles.Count -or $rewrites.fallback.Count -or $rewrites.afterFiles.Count -ne 1 -or
    $rewrites.afterFiles[0].source -cne '/api/:path*' -or
    $rewrites.afterFiles[0].destination -cne "$apiUrl/api/:path*") {
    throw 'Пересоберите web для локального API без переопределения ENIX_API_ORIGIN.'
}
$ports = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port
$clientPort = if ($WebKit) { 35443 } else { 3000 }
foreach ($port in $clientPort, 5080, 55438, 55904) {
    if ($port -in $ports) { throw "Порт $port уже занят. Чужие процессы не остановлены." }
}
$dotnet = (Get-Command dotnet.exe -CommandType Application | Select-Object -First 1).Source
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$children = [Collections.Generic.List[Diagnostics.Process]]::new()

function Start-ReviewService([string]$File, [string]$Directory, [string[]]$Arguments, [hashtable]$Settings) {
    $psi = [Diagnostics.ProcessStartInfo]::new($File)
    $psi.WorkingDirectory = $Directory
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.Environment.Clear()
    foreach ($name in 'PATH','SystemRoot','TEMP','TMP','DOTNET_ROOT','PATHEXT','COMSPEC','LANG',
        'ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','ALLUSERSPROFILE','SystemDrive','WINDIR',
        'USERPROFILE','APPDATA','LOCALAPPDATA','HOME') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $psi.Environment[$name] = $value }
    }
    foreach ($name in $Settings.Keys) { $psi.Environment[$name] = $Settings[$name] }
    foreach ($part in $Arguments) { $psi.ArgumentList.Add($part) }
    $child = [Diagnostics.Process]::Start($psi)
    $children.Add($child)
    return $child
}

function Wait-ReviewEndpoint([Diagnostics.Process]$Service, [string]$Url, [int]$Status) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($Service.HasExited) { throw "Служба для $Url остановилась с кодом $($Service.ExitCode)." }
        if ($signal.WaitOne(200)) { throw 'Запуск остановлен.' }
        try {
            $result = Invoke-WebRequest -Uri $Url -NoProxy -MaximumRedirection 0 -TimeoutSec 3 -SkipHttpErrorCheck
            if ($result.StatusCode -eq $Status) { return }
        } catch [Net.Http.HttpRequestException], [Threading.Tasks.TaskCanceledException] {}
    } while ($clock.Elapsed.TotalSeconds -lt 45)
    throw "Служба $Url не вернула ожидаемый код $Status. См. ручной запуск в docs/DEPLOYMENT.md."
}

$created = $false
$signal = [Threading.EventWaitHandle]::new($false, 'ManualReset', $eventName, [ref]$created)
if (!$created) { $signal.Dispose(); throw 'Запуск стенда уже выполняется.' }
$postgres = $null
$original = @{}
foreach ($name in 'POSTGRES_PASSWORD','ConnectionStrings__Postgres','ENIX_TEST_POSTGRES',
    'BodyPhotos__Endpoint','BodyPhotos__Bucket','BodyPhotos__AccessKey','BodyPhotos__SecretKey') {
    $original[$name] = [Environment]::GetEnvironmentVariable($name)
}
try {
    $s3 = Start-ReviewService "$PSHOME/pwsh.exe" $root @(
        '-NoProfile','-NonInteractive','-File',$photos,'serve','-Review'
    ) @{}
    Wait-ReviewEndpoint $s3 'http://127.0.0.1:55904/' 403
    . $photos env -Review
    . (Join-Path $PSScriptRoot 'local.ps1') portable -Review
    # Read the small file to completion. Cutting a lazy ReadLines pipeline short
    # keeps the handle open on Windows and blocks PostgreSQL's periodic PID check.
    $pidFile = Join-Path $data 'postmaster.pid'
    $postgres = [IO.File]::ReadAllLines($pidFile)[0]
    $settings = @{
        DOTNET_ENVIRONMENT='Development'
        ASPNETCORE_ENVIRONMENT='Development'
        ASPNETCORE_URLS=$apiUrl
        DOTNET_CLI_TELEMETRY_OPTOUT='1'
        ConnectionStrings__Postgres=$env:ConnectionStrings__Postgres
        BodyPhotos__Endpoint=$env:BodyPhotos__Endpoint
        BodyPhotos__Bucket=$env:BodyPhotos__Bucket
        BodyPhotos__AccessKey=$env:BodyPhotos__AccessKey
        BodyPhotos__SecretKey=$env:BodyPhotos__SecretKey
    }
    if ($WebKit) { $settings.Security__BrowserOrigin = 'https://127.0.0.1:35443' }
    $migration = Start-ReviewService $dotnet $apiDir @($api,'--migrate') $settings
    $migration.WaitForExit()
    if ($migration.ExitCode) { throw 'Не удалось подготовить схему БД. См. docs/DEPLOYMENT.md.' }
    $server = Start-ReviewService $dotnet $apiDir @($api) $settings
    Wait-ReviewEndpoint $server "$apiUrl/api/health/ready" 200
    if ($WebKit) {
        # The Playwright configuration owns the temporary HTTPS listener and certificate.
        # The test runner only receives browser settings, never database or S3 credentials.
        $runner = Join-Path $root 'node_modules/@playwright/test/cli.js'
        $testEnv = @{ ENIX_LIVE='1'; NEXT_TELEMETRY_DISABLED='1' }
        if ($env:PLAYWRIGHT_BROWSERS_PATH) { $testEnv.PLAYWRIGHT_BROWSERS_PATH = $env:PLAYWRIGHT_BROWSERS_PATH }
        if ($env:ENIX_SHOTS -eq '1') { $testEnv.ENIX_SHOTS = '1' }
        $tests = Start-ReviewService $node $root @(
            $runner, 'test', '--config', 'playwright.https.config.ts'
        ) $testEnv
        while (!$tests.WaitForExit(500)) {
            if ($signal.WaitOne(0)) { throw 'Проверка WebKit остановлена.' }
        }
        if ($tests.ExitCode) { throw 'Не все сценарии WebKit пройдены. См. docs/DEPLOYMENT.md.' }
        return
    }
    $client = Start-ReviewService $node $web @($next,'start','-H','127.0.0.1','-p','3000') @{
        NEXT_TELEMETRY_DISABLED='1'
    }
    Wait-ReviewEndpoint $client "$hostUrl/" 200
    Wait-ReviewEndpoint $client "$hostUrl/ru" 200
    Wait-ReviewEndpoint $client "$hostUrl/api/health/ready" 200
    Wait-ReviewEndpoint $client "$hostUrl/api/v1/profile" 401
    Write-Host "Дневник $hostUrl/  ·  Сайт $hostUrl/ru  ·  Только синтетические данные"
    if ($Check) {
        # A warm API connection pool alone can hide a blocked PostgreSQL listener.
        # Open a fresh connection across the server's one-minute PID check.
        $psql = Join-Path (Split-Path $control) 'psql.exe'
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $checks = 0
        Write-Host 'Проверяем новые подключения к БД и готовность API в течение 75 секунд.'
        do {
            if ($signal.WaitOne(3000)) { throw 'Проверка остановлена.' }
            $probe = Start-ReviewService $psql $root @(
                '-XAtqw','-h','127.0.0.1','-p','55438','-U','enixfit','-d','enixfit','-c','SELECT 1','-o','NUL'
            ) @{ PGPASSWORD=$env:POSTGRES_PASSWORD; PGCONNECT_TIMEOUT='4' }
            if (!$probe.WaitForExit(6000) -or $probe.ExitCode) {
                throw 'Новое соединение с PostgreSQL не прошло проверку. См. журнал изолированного кластера.'
            }
            $response = Invoke-WebRequest -Uri "$hostUrl/api/health/ready" -NoProxy -MaximumRedirection 0 -TimeoutSec 6
            if ($response.StatusCode -ne 200) { throw 'Не удалось подтвердить готовность API.' }
            $checks++
        } while ($timer.Elapsed.TotalSeconds -lt 75)
        Write-Host "Проверено подключений к PostgreSQL и ответов API на каждое из них — $checks."
    } else {
        Write-Host 'Для остановки нажмите Ctrl+C или выполните в другом окне pwsh -NoProfile -File ./infrastructure/review.ps1 -Stop'
        while (!$signal.WaitOne(1000)) {
            if ($s3.HasExited -or $server.HasExited -or $client.HasExited) {
                throw 'Одна из служб остановилась. См. ручной запуск в docs/DEPLOYMENT.md.'
            }
        }
    }
} finally {
    foreach ($name in $original.Keys) { [Environment]::SetEnvironmentVariable($name, $original[$name]) }
    try {
        $children.Reverse()
        foreach ($child in $children) {
            try {
                if (!$child.HasExited) { $child.Kill($true); $child.WaitForExit() }
            } catch [InvalidOperationException] {} finally { $child.Dispose() }
        }
        if ($postgres -and (Test-Path -LiteralPath $pidFile) -and
            $postgres -eq [IO.File]::ReadAllLines($pidFile)[0]) {
            & $control -D $data -m fast -w stop
            if ($LASTEXITCODE) { throw 'Проверьте остановку PostgreSQL по docs/DEPLOYMENT.md.' }
        }
    } finally { $signal.Dispose() }
}
