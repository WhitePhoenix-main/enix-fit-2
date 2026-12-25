# Dot-source in PowerShell 7 from any directory. Credentials are project-local.
param([ValidateSet("compose","portable","env")][string]$Mode = "compose", [switch]$Review)
& {
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$tools = Join-Path $root '.local'
if ($Review -and $Mode -eq "compose") { throw 'Use portable or env for the isolated review cluster.' }
$local = if ($Review) { Join-Path $tools 'review26/.local' } else { $tools }
$port = if ($Review) { 55438 } else { 55432 }
$pw = Join-Path $local 'postgres.password'
New-Item $local -ItemType Directory -Force | Out-Null
if (!$IsWindows) {
    chmod 700 $local
    if ($LASTEXITCODE) { throw 'Cannot restrict access to local credentials' }
}
if (!(Test-Path $pw)) {
    $random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
    [IO.File]::WriteAllText($pw, [Convert]::ToHexString($random))
}
$env:POSTGRES_PASSWORD = [IO.File]::ReadAllText($pw)
$pgBase = "Host=127.0.0.1;Port=$port;Username=enixfit;Password=$env:POSTGRES_PASSWORD"
$env:ConnectionStrings__Postgres = "$pgBase;Database=enixfit"
$env:ENIX_TEST_POSTGRES = "$pgBase;Database=enixfit_test"
if ($Mode -eq "compose") {
    docker compose -f (Join-Path $root 'compose.yaml') up -d --wait
    if ($LASTEXITCODE) { throw 'PostgreSQL container startup failed' }
}
if ($Mode -eq "portable") {
    $pgBin = Join-Path $tools "postgres/pgsql/bin"
    $pgData = Join-Path $local "data"
    if (!(Test-Path "$pgData/PG_VERSION")) {
        & "$pgBin/initdb.exe" -D $pgData -U enixfit -E UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$pw"
        if ($LASTEXITCODE) { throw 'initdb failed' }
    }
    & "$pgBin/pg_ctl.exe" status -D $pgData
    if ($LASTEXITCODE -eq 3) {
        & "$pgBin/pg_ctl.exe" -D $pgData -l "$local/postgres.log" -o "-h 127.0.0.1 -p $port" -w start
    }
    if ($LASTEXITCODE) { throw 'PostgreSQL startup failed' }
    $previousPassword = $env:PGPASSWORD
    try {
        $env:PGPASSWORD = $env:POSTGRES_PASSWORD
        foreach ($database in 'enixfit','enixfit_test') {
            $found = & "$pgBin/psql.exe" -XAtw -U enixfit -h 127.0.0.1 -p $port -d postgres -c "select 1 from pg_database where datname='$database'"
            if ($LASTEXITCODE) { throw 'Database check failed' }
            if ($found -ne '1') {
                & "$pgBin/createdb.exe" -w -U enixfit -h 127.0.0.1 -p $port $database
                if ($LASTEXITCODE) { throw 'Database creation failed' }
            }
        }
    } finally { $env:PGPASSWORD = $previousPassword }
}
}
