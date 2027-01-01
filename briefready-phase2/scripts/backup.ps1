param(
    [string]$BackupRoot = ".\backups",
    [string]$DbUser = "postgres",
    [string]$DbName = "briefready"
)

$ErrorActionPreference = "Stop"
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd_HHmmss")
$outDir = Join-Path $BackupRoot $stamp
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

if (Test-Path ".\briefready.db") {
    Copy-Item ".\briefready.db" (Join-Path $outDir "briefready.db")
    Write-Host "Backed up local SQLite database."
}

if (Test-Path ".\uploads") {
    Copy-Item ".\uploads" (Join-Path $outDir "uploads") -Recurse
    Write-Host "Backed up uploads directory."
}

if (Get-Command docker -ErrorAction SilentlyContinue) {
    docker compose exec -T db pg_dump -U $DbUser -d $DbName -Fc > (Join-Path $outDir "briefready.dump")
    Write-Host "Backed up PostgreSQL container database."
}

Write-Host "Backup complete: $outDir"
