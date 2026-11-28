# =====================================================================
# 知旅 · 本地一键部署脚本
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1            启动（首次会自动建库建表）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Down      停止（保留数据）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Reset     停止并清空数据卷（重新初始化）
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Status    只查看状态
# =====================================================================
[CmdletBinding()]
param(
    [switch]$Down,
    [switch]$Reset,
    [switch]$Status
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

$compose = @("compose", "-f", $composeFile)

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

Write-Host "[1/3] 启动容器 ..." -ForegroundColor Cyan
& docker @compose up -d
if ($LASTEXITCODE -ne 0) { throw "容器启动失败，请检查 docker 是否运行" }

Write-Host "[2/3] 等待服务健康 ..." -ForegroundColor Cyan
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

Write-Host "[3/3] 校验数据库初始化 ..." -ForegroundColor Cyan
$tableCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from information_schema.tables where table_schema='public'"
$extCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from pg_extension where extname='pg_trgm'"
$fkCount = & docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from pg_constraint where contype='f'"

Write-Host ""
Write-Host "部署完成" -ForegroundColor Green
$trgmText = if ($extCount.Trim() -eq "1") { "已启用" } else { "未启用（异常）" }
Write-Host "  业务表数量 : $($tableCount.Trim())（设计为 36）"
Write-Host "  pg_trgm    : $trgmText"
Write-Host "  物理外键数 : $($fkCount.Trim())（必须为 0）"
Write-Host ""
Show-Status
exit 0
