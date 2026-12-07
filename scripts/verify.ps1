# OpenSpecMarkdownReader local quality gate (Windows, PowerShell 5.1+)
#
# Modes (-Mode):
#   full     发布门禁:无条件全量验证(前端 + Vite 生产构建 + Rust + release 性能测试)
#   quick    提交门禁:按未提交 diff(含未跟踪文件)选择切片,只跑与本次改动相关的检查;
#            命中扫描/渲染热路径时自动追加 release 性能测试(SC-001/SC-002);
#            可追加 -WithPerf 强制运行性能测试
#   frontend | rust | perf  单独运行一个切片
#
# 任一步失败以非零退出码结束。

param(
    [ValidateSet("quick", "full", "frontend", "rust", "perf")]
    [string]$Mode = "full",
    [switch]$WithPerf
)

$ErrorActionPreference = "Stop"
# 管道输出按 UTF-8 编码,避免中文在重定向/管道中乱码
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

function Invoke-Step {
    param([string]$Name, [scriptblock]$Action)
    Write-Host ""
    Write-Host "=== $Name ===" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED: $Name (exit $LASTEXITCODE)" -ForegroundColor Red
        throw "Gate step failed: $Name"
    }
}

function Invoke-Slice {
    param([string]$Label, [object[]]$Steps)
    if ($null -eq $Steps -or $Steps.Count -eq 0) { return }
    Write-Host ""
    Write-Host "--- $Label ---" -ForegroundColor Magenta
    foreach ($step in $Steps) {
        Invoke-Step -Name $step.Name -Action $step.Action
    }
}

function Test-Changed {
    param([string[]]$Files, [string[]]$Patterns)
    foreach ($file in $Files) {
        foreach ($pattern in $Patterns) {
            if ($file -like $pattern) { return $true }
        }
    }
    return $false
}

# ---- slices ----
$frontendSteps = @(
    @{ Name = "npm run typecheck"; Action = { npm run typecheck } },
    @{ Name = "npm test";          Action = { npm test } },
    @{ Name = "npm run lint";      Action = { npm run lint } }
)
$buildSteps = @(
    @{ Name = "npm run build"; Action = { npm run build } }
)
$rustSteps = @(
    @{ Name = "cargo fmt --check"; Action = { cargo fmt --manifest-path src-tauri/Cargo.toml -- --check } },
    @{ Name = "cargo clippy";      Action = { cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings } },
    @{ Name = "cargo test";        Action = { cargo test --manifest-path src-tauri/Cargo.toml } }
)
# SC-001 / SC-002 预算按发布构建度量;perf_watch 覆盖监听空闲/突发预算。
$perfSteps = @(
    @{ Name = "cargo test (release perf)"; Action = { cargo test --release --manifest-path src-tauri/Cargo.toml --test perf_render --test perf_scan --test perf_watch } }
)

# ---- 域模式(git 输出为 '/' 分隔路径)----
$frontendPatterns = @(
    "src/**", "tests/**", "index.html",
    "tsconfig*.json", "vite.config.*", "vitest.config.*", "eslint.config.*",
    "package.json", "package-lock.json",
    ".prettierrc*", ".prettierignore"
)
# 命中这些时,前端切片追加 Vite 生产构建(vite 配置与入口文件只有构建才能覆盖)。
$buildConfigPatterns = @("vite.config.*", "index.html")
$rustPatterns = @(
    "src-tauri/src/**", "src-tauri/tests/**", "src-tauri/build.rs",
    "src-tauri/Cargo.toml", "src-tauri/Cargo.lock",
    "rustfmt.toml"
)
# SC-001 / SC-002 热路径:quick 模式命中即自动跑 release 性能测试。
# 若新增/重命名热路径模块,请同步维护此列表。
$hotPathPatterns = @(
    "src-tauri/src/scan.rs",
    "src-tauri/src/markdown.rs",
    "src-tauri/tests/perf_scan.rs",
    "src-tauri/tests/perf_render.rs"
)

try {
    switch ($Mode) {
        "full" {
            Write-Host "Gate mode: full (发布门禁, 无条件全量)" -ForegroundColor Cyan
            Invoke-Slice "frontend" $frontendSteps
            Invoke-Slice "vite production build" $buildSteps
            Invoke-Slice "rust" $rustSteps
            Invoke-Slice "release perf (SC-001/SC-002)" $perfSteps
        }
        "frontend" {
            Write-Host "Gate mode: frontend (单切片)" -ForegroundColor Cyan
            Invoke-Slice "frontend" $frontendSteps
        }
        "rust" {
            Write-Host "Gate mode: rust (单切片)" -ForegroundColor Cyan
            Invoke-Slice "rust" $rustSteps
        }
        "perf" {
            Write-Host "Gate mode: perf (单切片)" -ForegroundColor Cyan
            Invoke-Slice "release perf (SC-001/SC-002)" $perfSteps
        }
        "quick" {
            Write-Host "Gate mode: quick (提交门禁, diff 感知)" -ForegroundColor Cyan

            # 经 cmd /c 隔离 git 的 stderr:PS 5.1 会把原生 stderr 包装成
            # NativeCommandError,在 $ErrorActionPreference="Stop" 下会抛错。
            $gitOk = $true
            $diffed = @(& cmd /c "git -c core.quotepath=false diff HEAD --name-only 2>nul")
            $gitOk = $gitOk -and ($LASTEXITCODE -eq 0)
            $untracked = @(& cmd /c "git -c core.quotepath=false ls-files --others --exclude-standard 2>nul")
            $gitOk = $gitOk -and ($LASTEXITCODE -eq 0)
            $changed = @($diffed + $untracked | Where-Object { $_ } | Sort-Object -Unique)

            if (-not $gitOk) {
                Write-Host "[verify:quick] git 不可用或当前目录不是仓库:退化为前端+Rust 双切片。" -ForegroundColor Yellow
                Invoke-Slice "frontend" $frontendSteps
                Invoke-Slice "rust" $rustSteps
                return
            }
            if ($changed.Count -eq 0) {
                Write-Host "[verify:quick] 工作区相对 HEAD 无改动, 无需验证。" -ForegroundColor Green
                return
            }

            $runFrontend = Test-Changed $changed $frontendPatterns
            $runBuild    = Test-Changed $changed $buildConfigPatterns
            $rustChanged = @($changed | Where-Object { Test-Changed @($_) $rustPatterns })
            $runRust     = $rustChanged.Count -gt 0
            $runPerf     = $false
            $perfReason  = ""

            if ($WithPerf) {
                if ($runRust) {
                    $runPerf = $true
                    $perfReason = "-WithPerf 指定"
                } else {
                    Write-Host "[verify:quick] -WithPerf 但本次改动不含 Rust 代码, 跳过性能测试。" -ForegroundColor Yellow
                }
            } elseif ($runRust -and (Test-Changed $rustChanged $hotPathPatterns)) {
                $runPerf = $true
                $perfReason = "命中扫描/渲染热路径(自动)"
            }

            $covered = @($changed | Where-Object {
                (Test-Changed @($_) $frontendPatterns) -or
                (Test-Changed @($_) $rustPatterns) -or
                (Test-Changed @($_) $buildConfigPatterns)
            })
            $uncovered = @($changed | Where-Object { $covered -notcontains $_ })

            Write-Host ""
            Write-Host "[verify:quick] 变更文件: $($changed.Count) 个" -ForegroundColor Cyan
            Write-Host ("[verify:quick] 前端切片: {0} | Vite 构建: {1} | Rust 切片: {2} | release perf: {3}({4})" -f `
                $runFrontend, $runBuild, $runRust, $runPerf, $(if ($runPerf) { $perfReason } else { "跳过" }))
            if ($uncovered.Count -gt 0) {
                Write-Host "[verify:quick] 以下文件不受 quick 门禁覆盖(由发布门禁/构建流程兜底):" -ForegroundColor DarkGray
                foreach ($f in $uncovered) {
                    Write-Host "  - $f" -ForegroundColor DarkGray
                }
            }

            if (-not $runFrontend -and -not $runRust -and -not $runBuild) {
                Write-Host "[verify:quick] 本次改动不涉及代码检查域, 跳过全部检查。" -ForegroundColor Green
                return
            }

            if ($runFrontend) { Invoke-Slice "frontend" $frontendSteps }
            if ($runBuild)    { Invoke-Slice "vite production build" $buildSteps }
            if ($runRust)     { Invoke-Slice "rust" $rustSteps }
            if ($runPerf)     { Invoke-Slice "release perf (SC-001/SC-002)" $perfSteps }
        }
    }

    Write-Host ""
    Write-Host "All gate checks passed." -ForegroundColor Green
}
finally {
    Pop-Location
}