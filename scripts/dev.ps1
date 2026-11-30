# =====================================================================
# 知旅 · 应用进程起停（api / worker / web / admin）
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1          启动全部
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Status  查看状态
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Stop    全部停止
#
# 说明：用 WMI 以 DETACHED_PROCESS 方式启动，进程不挂在当前终端下，
#       关掉命令行窗口也不会被一起回收。
#       基础设施（PG/Redis/MinIO）由 scripts\deploy.ps1 管理，本脚本不动它。
# =====================================================================
[CmdletBinding()]
param(
    [switch]$Stop,
    [switch]$Status
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root ".logs"
$pidFile = Join-Path $logDir "pids.json"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$apps = @(
    @{ name = "api";    port = 3000; filter = @("--filter", "@zhilv/server", "dev");         url = "http://localhost:3000/api/v1/health"; health = $true },
    @{ name = "worker"; port = 0;    filter = @("--filter", "@zhilv/server", "dev:worker"); url = "(队列进程)"; health = $false },
    @{ name = "web";    port = 5173; filter = @("--filter", "@zhilv/web", "dev");           url = "http://localhost:5173/"; health = $false },
    @{ name = "admin";  port = 5174; filter = @("--filter", "@zhilv/admin", "dev");         url = "http://localhost:5174/"; health = $false }
)

function Test-Port([int]$port, [int]$attempts = 1) {
    if ($port -le 0) { return $false }
    for ($i = 0; $i -lt $attempts; $i += 1) {
        foreach ($text in @("127.0.0.1", "::1")) {
            $address = [System.Net.IPAddress]::Parse($text)
            $client = New-Object Net.Sockets.TcpClient($address.AddressFamily)
            try {
                if ($client.ConnectAsync($address, $port).Wait(600)) { $client.Close(); return $true }
            } catch {
            } finally {
                $client.Close()
            }
        }
        if ($i -lt $attempts - 1) { Start-Sleep -Milliseconds 500 }
    }
    return $false
}

# 端口对应的监听进程；nest --watch 会派生子进程，PID 文件里的父进程可能早已被替换，
# 所以停止时要按端口找真正的占用者。
function Get-PortOwner([int]$port) {
    if ($port -le 0) { return @() }
    return @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        Where-Object { $_ -gt 0 })
}

# 直接探服务本身而不只是端口：watch 重启时端口可能还通、但旧进程已不再响应。
# 不用 Invoke-WebRequest —— PowerShell 里单次调用约 2 秒，超时阈值等于自己跟自己打架。
function Test-Endpoint([string]$url) {
    if (-not $url) { return $false }
    $client = $null
    try {
        $uri = [uri]$url
        $client = New-Object Net.Sockets.TcpClient
        if (-not $client.ConnectAsync($uri.Host, $uri.Port).Wait(1200)) { return $false }

        $stream = $client.GetStream()
        $stream.ReadTimeout = 1500
        $request = "GET $($uri.PathAndQuery) HTTP/1.0`r`nHost: $($uri.Host)`r`nConnection: close`r`n`r`n"
        $bytes = [Text.Encoding]::ASCII.GetBytes($request)
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush()

        $reader = New-Object IO.StreamReader($stream)
        $statusLine = $reader.ReadLine()
        return ($statusLine -match '\s2\d\d\s')
    } catch {
        return $false
    } finally {
        if ($client) { $client.Close() }
    }
}

# 查本仓库启动的 server 进程（含 nest --watch 的子进程）
function Get-ServerProcess {
    return Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*zhilv*server*" -or $_.CommandLine -like "*nest start*" }
}

function Get-WorkerProcess {
    return Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*dist/worker*" -or $_.CommandLine -like "*dist\worker*" }
}

function Show-Status {
    Write-Host "应用进程" -ForegroundColor Cyan
    foreach ($app in $apps) {
        if ($app.port -gt 0) {
            # 先探健康接口：端口通但服务没起来时，旧实现会误报「运行中」
            $healthy = if ($app.health) { Test-Endpoint $app.url } else { Test-Port $app.port 2 }
            $alive = Test-Port $app.port
            $owner = @(Get-PortOwner $app.port)
            $process = if ($app.name -eq "api") { @(Get-ServerProcess) } else { @() }

            $state = if ($healthy) { "运行中" }
                     elseif ($alive -or $owner.Count -gt 0 -or $process.Count -gt 0) { "重启中" }
                     else { "未启动" }
            $color = if ($healthy) { "Green" } elseif ($state -eq "重启中") { "Yellow" } else { "DarkGray" }
            $suffix = if ($state -eq "重启中") { "（进程在，接口未就绪，通常在重新编译）" } else { "" }
            Write-Host ("  {0,-8} {1,-8} {2}{3}" -f $app.name, $state, $app.url, $suffix) -ForegroundColor $color
        } else {
            $alive = [bool](Get-WorkerProcess)
            $color = if ($alive) { "Green" } else { "DarkGray" }
            Write-Host ("  {0,-8} {1,-8} {2}" -f $app.name, $(if ($alive) { "运行中" } else { "未启动" }), $app.url) -ForegroundColor $color
        }
    }

    Write-Host ""
    Write-Host "基础设施" -ForegroundColor Cyan
    $containers = & docker ps --filter "name=zhilv-" --format "{{.Names}}|{{.Status}}"
    if ($containers) {
        foreach ($line in $containers) {
            $parts = $line -split '\|'
            Write-Host ("  {0,-16} {1}" -f $parts[0], $parts[1]) -ForegroundColor Green
        }
    } else {
        Write-Host "  未运行，请执行 scripts\deploy.ps1" -ForegroundColor Yellow
    }
}

if ($Status) {
    Show-Status
    exit 0
}

if ($Stop) {
    if (Test-Path $pidFile) {
        try {
            foreach ($record in @(Get-Content $pidFile -Raw -Encoding UTF8 | ConvertFrom-Json)) {
                if ($record.pid) { & taskkill /PID $record.pid /T /F 2>$null | Out-Null }
            }
        } catch {
        }
    }

    # 按端口清理：PID 文件里的父进程可能已被 watch 子进程替换，只杀 PID 文件会漏
    foreach ($app in $apps) {
        foreach ($ownerPid in (Get-PortOwner $app.port)) {
            & taskkill /PID $ownerPid /T /F 2>$null | Out-Null
        }
    }

    # 兜底：清掉本仓库启动的 node 与 cmd 进程
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*知旅*" } |
        ForEach-Object { & taskkill /PID $_.ProcessId /T /F 2>$null | Out-Null }

    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    Write-Host "应用进程已全部停止（基础设施仍保留，停止用 scripts\deploy.ps1 -Down）" -ForegroundColor Green
    exit 0
}

Write-Host "启动应用进程 ..." -ForegroundColor Cyan
$records = @()
foreach ($app in $apps) {
    if ($app.port -gt 0 -and (Test-Port $app.port)) {
        Write-Host ("  {0,-8} 端口已占用，跳过" -f $app.name) -ForegroundColor Yellow
        continue
    }

    $stdout = Join-Path $logDir "$($app.name).log"
    $stderr = Join-Path $logDir "$($app.name).err.log"
    # Start-Process 会为子进程建立独立的控制台，因此关掉当前终端不会带走服务；
    # 同时 -RedirectStandardOutput 能把日志正常落盘（WMI + DETACHED_PROCESS 下 node 写不进重定向文件）。
    $process = Start-Process -FilePath "pnpm.cmd" `
        -ArgumentList $app.filter `
        -WorkingDirectory $root `
        -PassThru -WindowStyle Hidden `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr

    $records += [pscustomobject]@{ name = $app.name; pid = $process.Id }
    Write-Host ("  {0,-8} 已启动 pid={1}" -f $app.name, $process.Id)
}

@($records) | ConvertTo-Json | Set-Content -Path $pidFile -Encoding UTF8

Write-Host "`n等待就绪 ..."
$deadline = (Get-Date).AddSeconds(120)
do {
    Start-Sleep -Seconds 3
    $ready = $true
    foreach ($app in $apps) {
        if ($app.port -gt 0 -and -not (Test-Port $app.port)) { $ready = $false }
    }
} until ($ready -or (Get-Date) -gt $deadline)

Write-Host ""
Show-Status
Write-Host ""
Write-Host "日志目录: .logs\" -ForegroundColor DarkGray
