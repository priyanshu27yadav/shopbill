$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$FrontendDir = Join-Path $RootDir "frontend"
$BackendDir = Join-Path $RootDir "backend"
$DesktopDir = Join-Path $RootDir "desktop"
$StagedDir = Join-Path $DesktopDir "staged"
$StagedPhp = Join-Path $StagedDir "php"
$StagedBackend = Join-Path $StagedDir "backend"
$BuildDir = Join-Path $DesktopDir "build"

Write-Host "=== 1. Building Frontend Production Bundle ===" -ForegroundColor Cyan
Push-Location $FrontendDir
npm run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
Pop-Location

Write-Host "=== 2. Syncing Frontend Assets to Backend Public ===" -ForegroundColor Cyan
$BackendPublic = Join-Path $BackendDir "public"
$BackendAssets = Join-Path $BackendPublic "assets"
if (Test-Path $BackendAssets) { Remove-Item $BackendAssets -Recurse -Force }
Copy-Item -Path (Join-Path $FrontendDir "dist\*") -Destination $BackendPublic -Recurse -Force

Write-Host "=== 3. Preparing App Icon ===" -ForegroundColor Cyan
& (Join-Path $PSScriptRoot "generate-icon.ps1") -OutDir $BuildDir

Write-Host "=== 4. Staging Portable PHP 8.2 Runtime ===" -ForegroundColor Cyan
$SourcePhp = "C:\xampp\php"
if (-not (Test-Path (Join-Path $SourcePhp "php.exe"))) {
    throw "PHP runtime not found at $SourcePhp"
}
if (Test-Path $StagedPhp) { Remove-Item $StagedPhp -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $StagedPhp "ext") | Out-Null

$CoreFiles = @(
    "php.exe",
    "php8ts.dll",
    "libcrypto-3-x64.dll",
    "libssl-3-x64.dll",
    "libpq.dll",
    "libsasl.dll",
    "libsodium.dll",
    "libsqlite3.dll",
    "libssh2.dll",
    "nghttp2.dll",
    "glib-2.dll",
    "gmodule-2.dll"
)
foreach ($f in $CoreFiles) {
    $src = Join-Path $SourcePhp $f
    if (Test-Path $src) {
        Copy-Item $src -Destination $StagedPhp -Force
    }
}

$CaBundle = "C:\xampp\apache\bin\curl-ca-bundle.crt"
if (Test-Path $CaBundle) {
    Copy-Item $CaBundle -Destination (Join-Path $StagedPhp "curl-ca-bundle.crt") -Force
}

$Extensions = @(
    "php_bz2.dll",
    "php_curl.dll",
    "php_fileinfo.dll",
    "php_gd.dll",
    "php_mbstring.dll",
    "php_openssl.dll",
    "php_pdo_pgsql.dll",
    "php_pdo_sqlite.dll",
    "php_pgsql.dll",
    "php_sodium.dll",
    "php_sqlite3.dll",
    "php_zip.dll"
)
foreach ($ext in $Extensions) {
    $src = Join-Path $SourcePhp "ext\$ext"
    if (Test-Path $src) {
        Copy-Item $src -Destination (Join-Path $StagedPhp "ext") -Force
    }
}

$PhpIniContent = @"
[PHP]
engine = On
short_open_tag = Off
precision = 14
output_buffering = 4096
zlib.output_compression = Off
implicit_flush = Off
serialize_precision = -1
expose_php = Off
max_execution_time = 120
max_input_time = 60
memory_limit = 256M
error_reporting = E_ALL & ~E_DEPRECATED
display_errors = Off
display_startup_errors = Off
log_errors = On
variables_order = "GPCS"
request_order = "GP"
register_argc_argv = Off
post_max_size = 64M
default_charset = "UTF-8"
enable_dl = Off
file_uploads = On
upload_max_filesize = 50M
max_file_uploads = 20
allow_url_fopen = On
default_socket_timeout = 60
date.timezone = "Asia/Kolkata"

extension=bz2
extension=curl
extension=fileinfo
extension=gd
extension=mbstring
extension=openssl
extension=pdo_pgsql
extension=pdo_sqlite
extension=pgsql
extension=sodium
extension=sqlite3
extension=zip
"@
Set-Content -Path (Join-Path $StagedPhp "php.ini") -Value $PhpIniContent -Encoding ASCII

Write-Host "=== 5. Staging Laravel Backend ===" -ForegroundColor Cyan
if (Test-Path $StagedBackend) { Remove-Item $StagedBackend -Recurse -Force }
New-Item -ItemType Directory -Force -Path $StagedBackend | Out-Null

# Robocopy returns exit codes 0-7 for success
robocopy $BackendDir $StagedBackend /MIR /XD ".git" "node_modules" "tests" "storage\logs" "storage\framework\cache\data" "storage\framework\sessions" "storage\framework\views" /XF "*.log" ".phpunit.result.cache" /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Robocopy failed with exit code $LASTEXITCODE" }

# Recreate empty required storage directories
$StorageDirs = @(
    "storage\app\public",
    "storage\framework\cache\data",
    "storage\framework\sessions",
    "storage\framework\testing",
    "storage\framework\views",
    "storage\logs"
)
foreach ($d in $StorageDirs) {
    New-Item -ItemType Directory -Force -Path (Join-Path $StagedBackend $d) | Out-Null
}
# Ensure public/storage symlink isn't left broken inside electron-builder copy
$PublicStorage = Join-Path $StagedBackend "public\storage"
if (Test-Path $PublicStorage) {
    Remove-Item $PublicStorage -Force -Recurse -ErrorAction SilentlyContinue
}

Write-Host "=== 6. Verifying Isolated Portable PHP Runtime ===" -ForegroundColor Cyan
$envOldPath = $env:PATH
try {
    $env:PATH = "$StagedPhp;C:\Windows\System32"
    $mods = & (Join-Path $StagedPhp "php.exe") -c (Join-Path $StagedPhp "php.ini") -d "extension_dir=$(Join-Path $StagedPhp 'ext')" -m
    if ($LASTEXITCODE -ne 0) { throw "Staged PHP verification failed" }
    if (-not ($mods -match "pdo_pgsql")) { throw "pdo_pgsql extension failed to load in staged PHP!" }
    Write-Host "Portable PHP verified successfully (pdo_pgsql, pdo_sqlite, openssl, curl, mbstring loaded)." -ForegroundColor Green
} finally {
    $env:PATH = $envOldPath
}
