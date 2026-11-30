<#
.SYNOPSIS
    初始化本地环境变量：复制 .env 模板，并生成必填的加密密钥。

.DESCRIPTION
    仅用于首次拉起项目。规则：
      - .env 已存在就完全不动（不覆盖任何已有配置）
      - 只在密钥缺失或明显是占位符时才生成
      - 已有的有效密钥绝不改写

    ⚠ PHONE_ENC_KEY / PHONE_HMAC_KEY 一旦投入使用就不能更换：
      - 换 ENC_KEY：库里已加密的手机号解不开
      - 换 HMAC_KEY：手机号查不到对应账号，用户无法登录
      如需重置，请连同数据库一起清空（deploy.ps1 -Reset）后重新初始化。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\gen-env.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$pairs = @(
    @{ Example = "apps\server\.env.example"; Target = "apps\server\.env" },
    @{ Example = "infra\docker\.env.example"; Target = "infra\docker\.env" }
)

function New-Hex([int]$bytes) {
    $buffer = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
    ($buffer | ForEach-Object { $_.ToString("x2") }) -join ""
}

# 判断一个密钥值是否可用：够长、纯 ASCII、不包含占位符特征
function Test-Secret([string]$value, [int]$minLength) {
    if ([string]::IsNullOrWhiteSpace($value)) { return $false }
    if ($value.Length -lt $minLength) { return $false }
    if ($value -match '[^\x20-\x7E]') { return $false }        # 含中文等非 ASCII，基本是模板占位
    if ($value -match 'change_me|your_|请生成|placeholder') { return $false }
    return $true
}

foreach ($pair in $pairs) {
    $example = Join-Path $root $pair.Example
    $target = Join-Path $root $pair.Target
    if (Test-Path $target) {
        Write-Host "[skip] $($pair.Target) 已存在，未做任何修改" -ForegroundColor DarkGray
    } else {
        if (-not (Test-Path $example)) { throw "模板缺失: $example" }
        Copy-Item $example $target
        Write-Host "[ok]   已创建 $($pair.Target)" -ForegroundColor Green
    }
}

# ---- 只补两个必填密钥，绝不改写已有效的值 ----
$serverEnv = Join-Path $root "apps\server\.env"
$lines = Get-Content $serverEnv -Encoding UTF8

function Get-Value($name) {
    $line = $lines | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
    if (-not $line) { return "" }
    return ($line -split "=", 2)[1].Trim()
}

$currentEnc = Get-Value "PHONE_ENC_KEY"
$currentHmac = Get-Value "PHONE_HMAC_KEY"
# ENC 必须是 64 位十六进制（服务端按 32 字节解析）；HMAC 只要求足够长的随机串
$validEnc = $currentEnc -match "^[0-9a-fA-F]{64}$"
$validHmac = Test-Secret $currentHmac 32

if ($validEnc -and $validHmac) {
    Write-Host "[skip] 加密密钥已存在且有效，未做任何修改" -ForegroundColor DarkGray
} else {
    $newEnc = if ($validEnc) { $currentEnc } else { New-Hex 32 }
    $newHmac = if ($validHmac) { $currentHmac } else { New-Hex 24 }
    $updated = $lines | ForEach-Object {
        if ($_ -match "^PHONE_ENC_KEY=") { "PHONE_ENC_KEY=$newEnc" }
        elseif ($_ -match "^PHONE_HMAC_KEY=") { "PHONE_HMAC_KEY=$newHmac" }
        else { $_ }
    }
    # 无 BOM 的 UTF-8，避免 .env 首行混入不可见字符
    [IO.File]::WriteAllLines($serverEnv, $updated, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[ok]   已生成 PHONE_ENC_KEY / PHONE_HMAC_KEY" -ForegroundColor Green
    Write-Host "       这两个值以后不能更换，否则手机号会解不开或查不到账号" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "下一步:" -ForegroundColor Cyan
Write-Host "  powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1"
Write-Host "  powershell -ExecutionPolicy Bypass -File scripts\dev.ps1"