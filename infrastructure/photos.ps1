# Local loopback-only S3 test service for synthetic media. No cloud configuration.
param([ValidateSet("env","install","serve")][string]$Mode = "env", [switch]$Review)
& {
    param([string]$Operation)
    $ErrorActionPreference = 'Stop'
    $root = Split-Path -Parent $PSScriptRoot
    $tools = Join-Path $root ".local/photos"
    $local = if ($Review) { Join-Path $root '.local/review26/.local/photos' } else { $tools }
    $null = [IO.Directory]::CreateDirectory($local)
    if ($IsWindows) {
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        & icacls.exe $local /inheritance:r /grant:r "*${sid}:(OI)(CI)F" | Out-Null
        if ($LASTEXITCODE) { throw 'Cannot restrict access to local photo credentials' }
    } else {
        & chmod 700 $local
        if ($LASTEXITCODE) { throw 'Cannot restrict access to local photo credentials' }
    }
    $platform = if ($IsWindows) { 'windows' } elseif ($IsLinux) { 'linux' } else { throw 'Local test service requires Windows or Linux x64' }
    if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') { throw 'Use an x64 system for the bundled test configuration' }
    $name = "rclone-v1.76.1-$platform-amd64"
    $file = if ($IsWindows) { "rclone.exe" } else { "rclone" }
    $bin = Join-Path $tools "$name/$file"
    if ($Operation -eq "install") {
        $hash = if ($IsWindows) { 'dd427474e0cdb8bf1461c742340c893f153ec7bede92e5c1c80659248ec1dfa8' }
                else { '76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31' }
        $null = [IO.Directory]::CreateDirectory($tools)
        $zip = Join-Path $tools "$name.zip"
        if (!(Test-Path -LiteralPath $zip) -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash) {
            Invoke-WebRequest -Uri "https://downloads.rclone.org/v1.76.1/$name.zip" -OutFile $zip -TimeoutSec 120
        }
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash) { throw 'S3 test tool checksum mismatch' }
        if (!(Test-Path -LiteralPath $bin)) {
            Expand-Archive -LiteralPath $zip -DestinationPath $tools
            if ($IsLinux) { & chmod 700 $bin }
        }
        & $bin version
        if ($LASTEXITCODE) { throw 'Cannot run the local S3 test tool' }
        return
    }
    $secret = Join-Path $local "key"
    if (!(Test-Path -LiteralPath $secret)) {
        $random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
        [IO.File]::WriteAllText($secret,[Convert]::ToHexString($random))
    }
    $accessKey = 'enixlocal'
    $secretKey = [IO.File]::ReadAllText($secret)
    if ($secretKey -notmatch '^[A-F0-9]{64}$') { throw 'Invalid local test credential' }
    if ($Operation -eq "serve") {
        if (!(Test-Path -LiteralPath $bin)) { throw 'Run infrastructure/photos.ps1 install first' }
        $objects = Join-Path $local "objects"
        $null = [IO.Directory]::CreateDirectory((Join-Path $objects "enix-fit-dev"))
        $null = [IO.Directory]::CreateDirectory((Join-Path $objects "enix-fit-test"))
        $previousKey = $env:RCLONE_AUTH_KEY
        try {
            $env:RCLONE_AUTH_KEY = '"' + $accessKey + ',' + $secretKey + '"'
            & $bin serve s3 $objects --config "" --addr "127.0.0.1:55904" --log-level ERROR
            if ($LASTEXITCODE) { throw 'Local S3 server stopped' }
        } finally { $env:RCLONE_AUTH_KEY = $previousKey }
        return
    }
    $env:BodyPhotos__Endpoint = 'http://127.0.0.1:55904'
    $env:BodyPhotos__Bucket = 'enix-fit-dev'
    $env:BodyPhotos__AccessKey = $accessKey
    $env:BodyPhotos__SecretKey = $secretKey
} $Mode
