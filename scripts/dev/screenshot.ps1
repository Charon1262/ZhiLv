param(
    [Parameter(Mandatory = $true)][string]$Token,
    [string]$StorageKey = 'zhilv.token',
    [Parameter(Mandatory = $true)][string]$Url,
    [Parameter(Mandatory = $true)][string]$OutFile,
    [int]$Width = 500,
    [int]$Height = 1000
)

$ErrorActionPreference = "Stop"
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$profile = Join-Path $env:TEMP "edge-cdp-profile"
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue

$proc = Start-Process $edge -ArgumentList @(
    "--headless=new", "--disable-gpu", "--hide-scrollbars",
    "--remote-debugging-port=9224", "--user-data-dir=$profile",
    "--window-size=$Width,$Height", "about:blank"
) -PassThru
Start-Sleep -Seconds 4

try {
    $targets = Invoke-RestMethod "http://127.0.0.1:9224/json" -TimeoutSec 5
    $page = $targets | Where-Object { $_.type -eq "page" } | Select-Object -First 1

    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $ws.ConnectAsync([Uri]$page.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait(5000) | Out-Null

    $script:nextId = 0
    function Send-Cdp([string]$method, $params) {
        $script:nextId++
        $payload = @{ id = $script:nextId; method = $method; params = $params } |
            ConvertTo-Json -Depth 8 -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
        $ws.SendAsync([ArraySegment[byte]]::new($bytes),
            [Net.WebSockets.WebSocketMessageType]::Text, $true,
            [Threading.CancellationToken]::None).Wait(5000) | Out-Null
        return $script:nextId
    }

    # 读取消息直到拿到指定 id 的响应（跳过各类事件）
    function Receive-Cdp([int]$wantedId, [int]$timeoutMs = 8000) {
        $buffer = New-Object byte[] 1048576
        $deadline = (Get-Date).AddMilliseconds($timeoutMs)
        $acc = New-Object IO.MemoryStream
        while ((Get-Date) -lt $deadline) {
            $seg = [ArraySegment[byte]]::new($buffer)
            $task = $ws.ReceiveAsync($seg, [Threading.CancellationToken]::None)
            if (-not $task.Wait(2000)) { continue }
            if ($task.Result.Count -gt 0) { $acc.Write($buffer, 0, $task.Result.Count) }
            if ($task.Result.EndOfMessage) {
                $text = [Text.Encoding]::UTF8.GetString($acc.ToArray())
                $acc = New-Object IO.MemoryStream
                try { $obj = $text | ConvertFrom-Json } catch { continue }
                if ($obj.id -eq $wantedId) { return $obj }
            }
        }
        return $null
    }

    Send-Cdp "Page.enable" @{} | Out-Null
    Send-Cdp "Runtime.enable" @{} | Out-Null
    $origin = ([Uri]$Url).GetLeftPart([UriPartial]::Authority)
    Send-Cdp "Page.navigate" @{ url = "$origin/login" } | Out-Null
    Start-Sleep -Seconds 4

    $evalId = Send-Cdp "Runtime.evaluate" @{
        expression = "localStorage.setItem('$StorageKey','$Token'); 'ok'"
    }
    Receive-Cdp $evalId | Out-Null

    Send-Cdp "Page.navigate" @{ url = $Url } | Out-Null
    Start-Sleep -Seconds 6

    $shotId = Send-Cdp "Page.captureScreenshot" @{ format = "png" }
    $shot = Receive-Cdp $shotId 15000
    if ($shot -and $shot.result.data) {
        [IO.File]::WriteAllBytes($OutFile, [Convert]::FromBase64String($shot.result.data))
        Write-Output "OK $OutFile"
    } else {
        Write-Output "NO_DATA"
    }

    $ws.CloseAsync([Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "",
        [Threading.CancellationToken]::None).Wait(2000) | Out-Null
} finally {
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
}
