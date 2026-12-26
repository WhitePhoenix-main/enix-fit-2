#requires -Version 7.2
# Регрессия для раннего отказа. Отдельная проверка не запускает миграции.
$ErrorActionPreference = 'Stop'
if ($args.Count) { throw 'Параметры не принимаются.' }
if (!$IsWindows) { throw 'Используйте Windows и PowerShell 7.' }

$review = Join-Path $PSScriptRoot '../../.local/review26'
function Get-UpgradeBuildCount {
    if (!(Test-Path -LiteralPath $review -PathType Container)) { return 0 }
    return @(Get-ChildItem -LiteralPath $review -Directory -Filter 'upgrade-*').Count
}

$before = Get-UpgradeBuildCount
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 45439)
try {
    $listener.ExclusiveAddressUse = $true
    $listener.Start(1)
    $reason = $null
    try { & (Join-Path $PSScriptRoot 'run.ps1') }
    catch { $reason = $_.Exception.Message }
    if ($reason -notlike 'Порт 127.0.0.1:45439 *' -or (Get-UpgradeBuildCount) -ne $before) {
        throw 'Ожидался отказ из-за занятого порта до создания каталога сборки.'
    }
    if ($listener.Pending()) { throw 'Обнаружено обращение к занятому порту.' }
    Write-Host 'Проверено. Отказ до сборки без подключения к чужой службе.'
} finally { $listener.Dispose() }
