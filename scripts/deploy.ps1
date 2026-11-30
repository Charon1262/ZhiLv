# =====================================================================
# 知旅 · 本地一键部署脚本
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1            启动（首次会自动建库建表）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Down      停止（保留数据）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Reset     停止并清空数据卷（重新初始化）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Status    只查看状态
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App       连应用容器一起启动（API / worker / nginx）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App -Build 强制重建应用镜像
# =====================================================================
[CmdletBinding()]
param(
    [switch]$Down,
    [switch]$Reset,
    [switch]$Status,
    [switch]$App,
    [switch]$Build
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $root "infra\docker\docker-compose.yml"
$envFile = Join-Path $root "infra\docker\.env"
$envExample = Join-Path $root "infra\docker\.env.example"

if (-not (Test-Path $composeFile)) { throw "找不到 compose 文件: $composeFile" }

if (-not (Test-Path $envFile)) {
    Copy-Item $envExample $envFile
    Write-Host "[i] 已从 .env.example 生成 .env，请确认其中的密码后再重跑本脚本。" -ForegroundColor Yellow
}

$appComposeFile = Join-Path $root "infra\docker\docker-compose.app.yml"

$compose = @("compose", "--env-file", $envFile, "-f", $composeFile)
if ($App) {
    if (-not (Test-Path $appComposeFile)) { throw "找不到应用 compose 文件: $appComposeFile" }
    $compose += @("-f", $appComposeFile)
}

function Show-Status {
    & docker @compose ps
    Write-Host ""
    Write-Host "连接信息" -ForegroundColor Cyan
    Write-Host "  PostgreSQL : localhost:5432  (库=zhilv 用户=zhilv)"
    Write-Host "  Redis      : localhost:6379"
    Write-Host "  MinIO API  : http://localhost:9000"
    Write-Host "  MinIO 控制台: http://localhost:9001"
}

if ($Down) {
    & docker @compose down
    exit 0
}

if ($Reset) {
    Write-Host "[!] 将删除数据卷，PG / Redis / MinIO 数据会全部清空。" -ForegroundColor Yellow
    & docker @compose down -v
}

if ($Status) {
    Show-Status
    exit 0
}

Write-Host "[1/4] 启动容器 ..." -ForegroundColor Cyan
$upArgs = @("up", "-d")
if ($App) {
    # 没有镜像时自动构建；已存在则直接启动，避免每次等待构建
    & docker image inspect zhilv-api:local *> $null
    $apiMissing = $LASTEXITCODE -ne 0
    & docker image inspect zhilv-web:local *> $null
    $webMissing = $LASTEXITCODE -ne 0
    if ($Build -or $apiMissing -or $webMissing) {
        Write-Host "      构建应用镜像（首次较慢，之后走缓存）..." -ForegroundColor DarkGray
        $upArgs += "--build"
    }
}
& docker @compose @upArgs
if ($LASTEXITCODE -ne 0) { throw "容器启动失败，请检查 docker 是否运行" }

Write-Host "[2/4] 等待服务健康 ..." -ForegroundColor Cyan
$targets = @("zhilv-postgres", "zhilv-redis", "zhilv-minio")
$deadline = (Get-Date).AddSeconds(150)
$allHealthy = $false
while ((Get-Date) -lt $deadline) {
    $pending = @()
    foreach ($name in $targets) {
        $state = & docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" $name 2>$null
        if ($state -ne "healthy") { $pending += "$name=$state" }
    }
    if ($pending.Count -eq 0) { $allHealthy = $true; break }
    Start-Sleep -Seconds 4
}

if (-not $allHealthy) {
    Write-Host "[!] 有服务未在 150 秒内就绪：" -ForegroundColor Red
    & docker @compose ps
    Write-Host "查看日志：docker logs zhilv-postgres --tail 50" -ForegroundColor Yellow
    exit 1
}

Write-Host "[3/4] 执行数据库迁移 ..." -ForegroundColor Cyan
Push-Location (Join-Path $root "apps\server")
try {
    & node scripts\migrate.mjs
    if ($LASTEXITCODE -ne 0) { throw "数据库迁移失败，请检查 apps\server\.env 中的 DATABASE_URL" }
} finally {
    Pop-Location
}

if ($App) {
    $apiDeadline = (Get-Date).AddSeconds(90)
    $apiHealthy = $false
    while ((Get-Date) -lt $apiDeadline) {
        $state = & docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" zhilv-api 2>$null
        if ($state -eq "healthy") { $apiHealthy = $true; break }
        Start-Sleep -Seconds 2
    }
    if ($apiHealthy) {
        Write-Host "      api 容器已就绪" -ForegroundColor DarkGray
    } else {
        Write-Host "[!] api 容器未在 90 秒内就绪，查看日志：docker logs zhilv-api --tail 50" -ForegroundColor Yellow
    }
}

Write-Host "[4/4] 校验数据库初始化 ..." -ForegroundColor Cyan
$tableCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from information_schema.tables where table_schema='public' and table_name <> 'schema_migrations'"
$extCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from pg_extension where extname='pg_trgm'"
$fkCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from pg_constraint where contype='f'"

Write-Host ""
Write-Host "部署完成" -ForegroundColor Green
$trgmText = if ($extCount.Trim() -eq "1") { "已启用" } else { "未启用（异常）" }
Write-Host "  业务表数量 : $($tableCount.Trim())（设计为 37，不含迁移记录表）"
Write-Host "  pg_trgm    : $trgmText"
Write-Host "  物理外键数 : $($fkCount.Trim())（必须为 0）"
if ($App) {
    $webPort = "8080"
    if (Test-Path $envFile) {
        $line = Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -match "^WEB_PORT=" } | Select-Object -First 1
        if ($line) { $webPort = ($line -split "=", 2)[1].Trim() }
    }
    Write-Host ""
    Write-Host "应用入口" -ForegroundColor Cyan
    Write-Host "  C 端      : http://localhost:$webPort/"
    Write-Host "  管理端    : http://localhost:$webPort/admin/"
    Write-Host "  接口      : http://localhost:$webPort/api/v1/health"
}
Write-Host ""
Show-Status
exit 0
