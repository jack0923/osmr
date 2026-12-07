# Regression harness for the OpenSpecMarkdownReader close watchdog (bug: osmr-close-watchdog).
#
# Phase 1 (normal close): with a live WebView2, closing must finish quickly.
# Phase 2 (dead WebView2): after its WebView2 processes are killed, a close
# request must still destroy the window via the Rust watchdog (5s timeout)
# instead of leaving an unclosable zombie window.
#
# Requires a release build: npm run build:app
# Exit codes: 0 pass, 1 fail.

param(
    [string]$ExePath = (Join-Path (Split-Path -Parent $PSScriptRoot) "src-tauri/target/release/osmr.exe"),
    [int]$NormalTimeoutSeconds = 5,
    [int]$DeadWebviewTimeoutSeconds = 12,
    # Give the frontend time to register its close listener before the WebView2
    # is killed. Without a registered listener Tauri closes immediately and the
    # watchdog path is never exercised.
    [int]$LoadSettleSeconds = 5
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

if (-not (Test-Path $ExePath)) {
    Write-Host "未找到 $ExePath，请先运行 npm run build:app。" -ForegroundColor Red
    exit 2
}

$existing = Get-Process -Name osmr -ErrorAction SilentlyContinue
if ($null -ne $existing) {
    $ids = ($existing | ForEach-Object { $_.Id }) -join ", "
    Write-Host "检测到正在运行的 OpenSpecMarkdownReader（PID $ids）。本脚本会结束它启动的实例，请先关闭现有窗口再运行。" -ForegroundColor Red
    exit 2
}

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class OsmdCloseTest {
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
}
"@

$WM_CLOSE = 0x0010

function Start-TestApp {
    $process = Start-Process -FilePath $ExePath -PassThru
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 250
        $process.Refresh()
        if ($process.HasExited) { throw "OpenSpecMarkdownReader 启动后自行退出。" }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) { return $process }
    }
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    throw "等待 OpenSpecMarkdownReader 主窗口超时。"
}

function Get-AppWebviewProcesses {
    Get-CimInstance Win32_Process |
        Where-Object {
            $_.Name -eq 'msedgewebview2.exe' -and
            $_.CommandLine -match 'pro\.qyun\.osmr'
        }
}

function Wait-ForExit {
    param(
        [System.Diagnostics.Process]$Process,
        [int]$TimeoutSeconds
    )
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 200
        if ($Process.HasExited) {
            $sw.Stop()
            return $sw.Elapsed.TotalSeconds
        }
    }
    return $null
}

function Stop-TestApp {
    param([System.Diagnostics.Process]$Process)
    if ($null -ne $Process -and -not $Process.HasExited) {
        Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
    }
}

$failed = $false

# --- Phase 1: normal close with a live WebView2 -------------------------
Write-Host "阶段 1/2：正常关闭（WebView2 存活）..." -ForegroundColor Cyan
$app = $null
try {
    $app = Start-TestApp
    Start-Sleep -Seconds 2
    [OsmdCloseTest]::PostMessage($app.MainWindowHandle, $WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    $elapsed = Wait-ForExit -Process $app -TimeoutSeconds $NormalTimeoutSeconds
    if ($null -eq $elapsed) {
        Write-Host "失败：正常关闭在 ${NormalTimeoutSeconds}s 内未完成。" -ForegroundColor Red
        $failed = $true
    } else {
        Write-Host ("通过：正常关闭耗时 {0:N2}s。" -f $elapsed) -ForegroundColor Green
    }
} catch {
    Write-Host ("失败：" + $_.Exception.Message) -ForegroundColor Red
    $failed = $true
} finally {
    Stop-TestApp -Process $app
}

# --- Phase 2: close after the WebView2 host is gone ---------------------
Write-Host "阶段 2/2：WebView2 崩溃后关闭..." -ForegroundColor Cyan
$app = $null
try {
    $app = Start-TestApp
    $webviewDeadline = (Get-Date).AddSeconds(20)
    $webviews = @()
    while ((Get-Date) -lt $webviewDeadline) {
        $webviews = @(Get-AppWebviewProcesses)
        if ($webviews.Count -gt 0) { break }
        Start-Sleep -Milliseconds 500
    }
    if ($webviews.Count -eq 0) {
        throw "未发现该实例的 WebView2 进程，无法模拟崩溃。"
    }

    Start-Sleep -Seconds $LoadSettleSeconds
    $app.Refresh()
    if ($app.HasExited) {
        throw "等待页面加载期间 OpenSpecMarkdownReader 自行退出。"
    }
    $webviews = @(Get-AppWebviewProcesses)
    if ($webviews.Count -eq 0) {
        throw "等待页面加载后未发现 WebView2 进程，无法模拟崩溃。"
    }

    $webviews | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
    $app.Refresh()
    if ($app.HasExited) {
        throw "结束 WebView2 后 OpenSpecMarkdownReader 意外退出，无法验证看门狗。"
    }

    [OsmdCloseTest]::PostMessage($app.MainWindowHandle, $WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    $elapsed = Wait-ForExit -Process $app -TimeoutSeconds $DeadWebviewTimeoutSeconds
    if ($null -eq $elapsed) {
        Write-Host "失败：WebView2 已死，但窗口在 ${DeadWebviewTimeoutSeconds}s 内仍未关闭。" -ForegroundColor Red
        $failed = $true
    } elseif ($elapsed -lt 3) {
        Write-Host ("失败：窗口在 {0:N2}s 内关闭，早于看门狗应有的确认等待，可能未走到预期路径。" -f $elapsed) -ForegroundColor Red
        $failed = $true
    } else {
        Write-Host ("通过：WebView2 已死后 {0:N2}s 由看门狗关闭窗口。" -f $elapsed) -ForegroundColor Green
    }
} catch {
    Write-Host ("失败：" + $_.Exception.Message) -ForegroundColor Red
    $failed = $true
} finally {
    Stop-TestApp -Process $app
}

if ($failed) {
    Write-Host "回归验证失败。" -ForegroundColor Red
    exit 1
}

Write-Host "回归验证通过。" -ForegroundColor Green
exit 0