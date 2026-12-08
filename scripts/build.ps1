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

# ---- 更新通道与签名(构建期注入) ----
# OSMR_CHANNEL / OSMR_UPDATE_BASE 由 Rust 的 option_env! 在编译期读取；
# TAURI_SIGNING_PRIVATE_KEY 由 Tauri 打包器读取并生成 .sig。
$channel = if ($env:OSMR_CHANNEL) { $env:OSMR_CHANNEL.Trim() } else { "stable" }
if ($channel -notin @("stable", "dev")) {
    Write-Host "OSMR_CHANNEL 不合法：$channel（只支持 stable / dev）。" -ForegroundColor Red
    exit 2
}
$base = $env:OSMR_UPDATE_BASE
if ($base -and $base -notmatch '^https?://') {
    Write-Host "OSMR_UPDATE_BASE 不合法：$base（需以 http:// 或 https:// 开头）。" -ForegroundColor Red
    exit 2
}
if ($Target -eq "installer" -and -not $env:TAURI_SIGNING_PRIVATE_KEY) {
    Write-Host "缺少 TAURI_SIGNING_PRIVATE_KEY：安装包必须签名，客户端才能验证更新。" -ForegroundColor Red
    Write-Host "请在构建机设置对应通道的私钥环境变量（stable / dev 各一套）后重试。" -ForegroundColor Red
    exit 2
}
$env:OSMR_CHANNEL = $channel
if ($base) { $env:OSMR_UPDATE_BASE = $base }

Write-Host "更新通道: $channel$(if ($channel -eq 'dev') { '（开发版）' } else { '' })"
Write-Host "更新端点: $(if ($base) { $base } else { '未设置（客户端将静默禁用更新）' })"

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

        $signature = Get-ChildItem $bundleDir -Filter "$($installer.Name).sig" -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($null -ne $signature) {
            Write-Host "更新签名: $($signature.FullName)"
        } else {
            Write-Host "未找到更新签名（$($installer.Name).sig）：请确认 createUpdaterArtifacts 与签名私钥。" -ForegroundColor Red
            exit 1
        }
        Write-Host ""
        Write-Host "发布示例（在仓库根目录）:" -ForegroundColor Cyan
        Write-Host "  node scripts/publish-update.mjs --artifact `"$($installer.FullName)`" --channel $channel --base <更新端点前缀> --out <目标目录>"
    } else {
        Write-Host "未找到 NSIS 安装包（$bundleDir）。" -ForegroundColor Yellow
    }
}

exit 0