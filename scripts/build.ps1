# Standard manual build entry.
#   npm run build:app        -> release exe only (no installer)
#   npm run build:installer  -> release exe + NSIS installer
# Exit codes: 0 success, 1 build failure, 2 preflight failure.

param(
    [ValidateSet("app", "installer")]
    [string]$Target = "app"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$npm = Get-Command npm -ErrorAction SilentlyContinue
if ($null -eq $npm) {
    Write-Host "未找到 npm（需要 Node.js 22+）。请安装 Node.js 后重试。" -ForegroundColor Red
    exit 2
}

$running = Get-Process -Name osmr -ErrorAction SilentlyContinue
if ($null -ne $running) {
    $ids = ($running | ForEach-Object { $_.Id }) -join ", "
    Write-Host "OpenSpecMarkdownReader 正在运行（PID $ids）。" -ForegroundColor Red
    Write-Host "请先关闭应用（保存未保存的编辑），再重新构建；Windows 无法覆盖正在运行的 exe。" -ForegroundColor Red
    exit 2
}

$exePath = Join-Path $root "src-tauri/target/release/osmr.exe"
$started = Get-Date

if ($Target -eq "app") {
    Write-Host "构建 release exe（不生成安装包）..." -ForegroundColor Cyan
    & npm run tauri -- build --no-bundle
} else {
    Write-Host "构建 release exe 与 NSIS 安装包..." -ForegroundColor Cyan
    & npm run tauri -- build
}

$code = $LASTEXITCODE
$elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 1)

if ($code -ne 0) {
    Write-Host ""
    Write-Host "构建失败（退出码 $code，耗时 $elapsed 秒）。" -ForegroundColor Red

    $locked = $false
    if (Test-Path $exePath) {
        try {
            $stream = [System.IO.File]::Open($exePath, "Open", "ReadWrite", "None")
            $stream.Close()
        } catch {
            $locked = $true
        }
    }
    $stillRunning = Get-Process -Name osmr -ErrorAction SilentlyContinue
    if ($locked -or $null -ne $stillRunning) {
        Write-Host "输出文件被占用：请关闭正在运行的 OpenSpecMarkdownReader 后重试。" -ForegroundColor Yellow
    } else {
        Write-Host "请查看上方错误信息；若包含 '拒绝访问' 或 'os error 5'，通常是输出文件被其他进程占用。" -ForegroundColor Yellow
    }
    exit 1
}

if (-not (Test-Path $exePath)) {
    Write-Host "构建报告成功，但未找到产物：$exePath" -ForegroundColor Red
    exit 1
}

$exe = Get-Item $exePath
Write-Host ""
Write-Host "构建成功（耗时 $elapsed 秒）。" -ForegroundColor Green
Write-Host "exe: $($exe.FullName)"
Write-Host "大小: $([Math]::Round($exe.Length / 1MB, 2)) MB"

if ($Target -eq "installer") {
    $bundleDir = Join-Path $root "src-tauri/target/release/bundle/nsis"
    $installer = Get-ChildItem $bundleDir -Filter "*.exe" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if ($null -ne $installer) {
        Write-Host "安装包: $($installer.FullName)"
        Write-Host "大小: $([Math]::Round($installer.Length / 1MB, 2)) MB"
    } else {
        Write-Host "未找到 NSIS 安装包（$bundleDir）。" -ForegroundColor Yellow
    }
}

exit 0