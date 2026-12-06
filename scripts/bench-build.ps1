# Build-time benchmark for the release exe.
# Scenarios: no-change, frontend, rust, clean.
# Usage:
#   npm run bench:build -- -Label baseline -Scenarios no-change,frontend,rust
#   npm run bench:build -- -Label optimized -Scenarios clean -AllowClean

param(
    [ValidateSet("baseline", "optimized")]
    [string]$Label = "optimized",

    [int]$Runs = 3,

    [string[]]$Scenarios = @("no-change", "frontend", "rust", "clean"),

    [switch]$AllowClean,

    [switch]$Phases,

    [string]$OutputDirectory = "benchmarks",

    [switch]$Enforce
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$Scenarios = @($Scenarios | ForEach-Object { $_ -split "," } | ForEach-Object { $_.Trim() } | Where-Object { $_ })

$knownScenarios = @("no-change", "frontend", "rust", "clean")
if (-not $PSBoundParameters.ContainsKey("Scenarios")) {
    # clean is destructive; only include it by default when explicitly allowed.
    $Scenarios = if ($AllowClean) { @("no-change", "frontend", "rust", "clean") } else { @("no-change", "frontend", "rust") }
}
foreach ($scenario in $Scenarios) {
    if ($knownScenarios -notcontains $scenario) {
        Write-Host "未知场景: $scenario（可选: $($knownScenarios -join ', ')）" -ForegroundColor Red
        exit 2
    }
}
if ($Scenarios -contains "clean" -and -not $AllowClean) {
    Write-Host "clean 场景会删除 src-tauri/target（约 12GB）与 dist；请显式传入 -AllowClean。" -ForegroundColor Red
    exit 2
}
if ($Runs -lt 1) {
    Write-Host "-Runs 必须 >= 1。" -ForegroundColor Red
    exit 2
}
if ($Runs -lt 3) {
    Write-Warning "Runs < 3：结果不满足基准契约的中位数要求，仅用于调试。"
}

# ---------- preflight ----------
$npm = Get-Command npm -ErrorAction SilentlyContinue
if ($null -eq $npm) {
    Write-Host "未找到 npm（需要 Node.js 22+）。" -ForegroundColor Red
    exit 2
}
$running = Get-Process -Name mdreader -ErrorAction SilentlyContinue
if ($null -ne $running) {
    $ids = ($running | ForEach-Object { $_.Id }) -join ", "
    Write-Host "MDReader 正在运行（PID $ids）。请先关闭应用（保存未保存的编辑），再运行基准。" -ForegroundColor Red
    exit 2
}

$exePath = Join-Path $root "src-tauri/target/release/mdreader.exe"
$cssPath = Join-Path $root "src/styles/app.css"
$libPath = Join-Path $root "src-tauri/src/lib.rs"
$frontendCache = Join-Path $root "node_modules/.cache/mdreader/frontend-build.json"
function Read-Utf8Text([string]$path) {
    return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
}

$version = (Read-Utf8Text (Join-Path $root "package.json") | ConvertFrom-Json).version
$budgets = @{
    noChangeMs = 30000
    frontendMs = 90000
    rustMs     = 120000
    cleanRatio = 0.7
}

function Get-Median([long[]]$values) {
    if ($null -eq $values -or $values.Count -eq 0) { return 0 }
    $sorted = $values | Sort-Object
    $count = $sorted.Count
    if ($count % 2 -eq 1) {
        return [long]$sorted[[int](($count - 1) / 2)]
    }
    $a = [long]$sorted[[int]($count / 2 - 1)]
    $b = [long]$sorted[[int]($count / 2)]
    return [long][Math]::Round(($a + $b) / 2.0)
}

function Get-Artifact {
    if (-not (Test-Path $exePath)) { return $null }
    $file = Get-Item $exePath
    $hash = (Get-FileHash $exePath -Algorithm SHA256).Hash.ToLowerInvariant()
    return [pscustomobject]@{
        kind      = "exe"
        path      = "src-tauri/target/release/mdreader.exe"
        sizeBytes = $file.Length
        sha256    = $hash
        version   = $version
    }
}

function Get-ProfileConfig {
    $text = Read-Utf8Text (Join-Path $root "src-tauri/Cargo.toml")
    $match = [regex]::Match($text, '(?ms)^\[profile\.release\](.*?)(?=^\[|\z)')
    $section = if ($match.Success) { $match.Groups[1].Value } else { "" }
    function Read-Value([string]$pattern, [string]$fallback) {
        $m = [regex]::Match($section, $pattern)
        if ($m.Success) { return $m.Groups[1].Value } else { return $fallback }
    }
    $cgu = Read-Value 'codegen-units\s*=\s*(\d+)' "16"
    $lto = Read-Value 'lto\s*=\s*"([^"]+)"' "false"
    $opt = Read-Value 'opt-level\s*=\s*(\d+)' "3"
    $strip = Read-Value 'strip\s*=\s*(true|false)' "false"
    return [pscustomobject]@{
        codegenUnits = [int]$cgu
        lto          = $lto
        optLevel     = [int]$opt
        strip        = ($strip -eq "true")
    }
}

function Get-MachineInfo {
    $os = [System.Environment]::OSVersion.VersionString
    $cpu = ""
    $ramGb = 0
    try {
        $cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
        $ramGb = [Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
    } catch {
        # Environment info is best-effort.
    }
    return [pscustomobject]@{
        os    = $os
        cpu   = $cpu
        cores = [System.Environment]::ProcessorCount
        ramGb = $ramGb
    }
}

function Get-Commit {
    $commit = (git rev-parse --short HEAD 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($commit)) { return "unknown" }
    $dirty = (git status --porcelain 2>$null)
    if (-not [string]::IsNullOrWhiteSpace($dirty)) { return "$($commit.Trim())-dirty" }
    return $commit.Trim()
}

function Measure-Build {
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    # Out-Host streams output without adding it to the function's return value.
    & npm run tauri -- build --no-bundle | Out-Host
    $code = $LASTEXITCODE
    $watch.Stop()
    if ($code -ne 0) {
        throw "构建失败（npm 退出码 $code）"
    }
    return $watch.ElapsedMilliseconds
}

function Measure-Phases {
    $frontendWatch = [System.Diagnostics.Stopwatch]::StartNew()
    & node scripts/build-frontend.mjs --force | Out-Host
    $frontendCode = $LASTEXITCODE
    $frontendWatch.Stop()
    if ($frontendCode -ne 0) { throw "前端构建失败（退出码 $frontendCode）" }

    $rustWatch = [System.Diagnostics.Stopwatch]::StartNew()
    & cargo build --release --manifest-path src-tauri/Cargo.toml | Out-Host
    $rustCode = $LASTEXITCODE
    $rustWatch.Stop()
    if ($rustCode -ne 0) { throw "cargo build 失败（退出码 $rustCode）" }

    return [pscustomobject]@{
        frontendMs = $frontendWatch.ElapsedMilliseconds
        rustMs     = $rustWatch.ElapsedMilliseconds
        bundleMs   = $null
    }
}

function New-Result([string]$scenario, [long[]]$runsMs) {
    $median = Get-Median $runsMs
    $budget = $null
    $passed = $null
    switch ($scenario) {
        "no-change" { $budget = $budgets.noChangeMs; $passed = ($median -le $budget) }
        "frontend" { $budget = $budgets.frontendMs; $passed = ($median -le $budget) }
        "rust" { $budget = $budgets.rustMs; $passed = ($median -le $budget) }
    }
    return [pscustomobject]@{
        scenario = $scenario
        runsMs   = $runsMs
        medianMs = $median
        phases   = $null
        artifact = Get-Artifact
        passed   = $passed
    }
}

$results = New-Object System.Collections.ArrayList
$phaseSample = $null
if ($Phases) {
    Write-Host "采分阶段耗时（frontend / rust）..." -ForegroundColor Cyan
    $phaseSample = Measure-Phases
}

foreach ($scenario in $Scenarios) {
    Write-Host ""
    Write-Host "=== 场景: $scenario ===" -ForegroundColor Cyan
    $runsMs = New-Object System.Collections.ArrayList

    switch ($scenario) {
        "no-change" {
            # Warm-up build, then measure repeated builds.
            Write-Host "预热构建（不计入中位数）..."
            [void](Measure-Build)
            for ($i = 0; $i -lt $Runs; $i++) {
                $elapsed = Measure-Build
                [void]$runsMs.Add($elapsed)
                Write-Host "  run $($i + 1)/$Runs`: $([Math]::Round($elapsed / 1000.0, 2))s"
            }
        }
        "frontend" {
            for ($i = 0; $i -lt $Runs; $i++) {
                $original = [System.IO.File]::ReadAllText($cssPath, [System.Text.Encoding]::UTF8)
                try {
                    $marker = "`n/* bench-build $([guid]::NewGuid()) */`n"
                    [System.IO.File]::WriteAllText($cssPath, $original + $marker, (New-Object System.Text.UTF8Encoding($false)))
                    $elapsed = Measure-Build
                    [void]$runsMs.Add($elapsed)
                    Write-Host "  run $($i + 1)/$Runs`: $([Math]::Round($elapsed / 1000.0, 2))s"
                } finally {
                    [System.IO.File]::WriteAllText($cssPath, $original, (New-Object System.Text.UTF8Encoding($false)))
                }
            }
            # Bring dist back in sync with the restored source (not measured).
            Write-Host "恢复前端产物（不计入中位数）..."
            [void](Measure-Build)
        }
        "rust" {
            for ($i = 0; $i -lt $Runs; $i++) {
                (Get-Item $libPath).LastWriteTime = Get-Date
                $elapsed = Measure-Build
                [void]$runsMs.Add($elapsed)
                Write-Host "  run $($i + 1)/$Runs`: $([Math]::Round($elapsed / 1000.0, 2))s"
            }
        }
        "clean" {
            for ($i = 0; $i -lt $Runs; $i++) {
                Write-Host "  清理缓存..."
                & cargo clean --manifest-path src-tauri/Cargo.toml
                if ($LASTEXITCODE -ne 0) { throw "cargo clean 失败（退出码 $LASTEXITCODE）" }
                Remove-Item -Recurse -Force (Join-Path $root "dist") -ErrorAction SilentlyContinue
                Remove-Item -Force $frontendCache -ErrorAction SilentlyContinue
                $elapsed = Measure-Build
                [void]$runsMs.Add($elapsed)
                Write-Host "  run $($i + 1)/$Runs`: $([Math]::Round($elapsed / 1000.0, 2))s"
            }
        }
    }

    $result = New-Result $scenario ([long[]]$runsMs.ToArray())
    if ($phaseSample -and $null -eq $result.phases) { $result.phases = $phaseSample }
    [void]$results.Add($result)
}

# ---------- baseline comparison ----------
$outDir = if ([System.IO.Path]::IsPathRooted($OutputDirectory)) { $OutputDirectory } else { Join-Path $root $OutputDirectory }

$baselineMedians = @{}
$baselinePath = $null
if (Test-Path $outDir) {
    $candidate = Get-ChildItem $outDir -Filter "*-baseline.json" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if ($null -ne $candidate) {
        $baselinePath = $candidate.FullName
        try {
            $baselineJson = Read-Utf8Text $baselinePath | ConvertFrom-Json
            foreach ($entry in $baselineJson.results) {
                $baselineMedians[$entry.scenario] = [long]$entry.medianMs
            }
        } catch {
            Write-Warning "无法解析 baseline 报告 ${baselinePath}: $($_.Exception.Message)"
        }
    }
}

$cleanResult = $results | Where-Object { $_.scenario -eq "clean" } | Select-Object -First 1
if ($null -ne $cleanResult) {
    if ($baselineMedians.ContainsKey("clean") -and $baselineMedians["clean"] -gt 0) {
        $ratio = [Math]::Round($cleanResult.medianMs / [double]$baselineMedians["clean"], 4)
        $cleanResult | Add-Member -NotePropertyName "ratioVsBaseline" -NotePropertyValue $ratio -Force
        $cleanResult.passed = ($ratio -le $budgets.cleanRatio)
    } else {
        $cleanResult.passed = $null
        Write-Warning "clean 场景缺少 baseline 对比，无法判定 30% 提速目标。"
    }
}

$noChange = $results | Where-Object { $_.scenario -eq "no-change" } | Select-Object -First 1
$frontend = $results | Where-Object { $_.scenario -eq "frontend" } | Select-Object -First 1
if ($null -ne $noChange -and $null -ne $frontend -and
    $null -ne $noChange.artifact -and $null -ne $frontend.artifact -and
    $noChange.artifact.sha256 -eq $frontend.artifact.sha256) {
    Write-Warning "frontend 场景产物与 no-change 相同，可能存在陈旧前端。"
    if ($null -ne $frontend) { $frontend.passed = $false }
}

# ---------- report ----------
$generatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$report = [pscustomobject]@{
    schemaVersion = 1
    label         = $Label
    generatedAt   = $generatedAt
    machine       = Get-MachineInfo
    commit        = Get-Commit
    profile       = Get-ProfileConfig
    budgets       = [pscustomobject]@{
        noChangeMs   = $budgets.noChangeMs
        frontendMs   = $budgets.frontendMs
        rustMs       = $budgets.rustMs
        cleanMaxRatio = $budgets.cleanRatio
    }
    baseline      = [pscustomobject]@{
        noChangeMs = $baselineMedians["no-change"]
        frontendMs = $baselineMedians["frontend"]
        rustMs     = $baselineMedians["rust"]
        cleanMs    = $baselineMedians["clean"]
        report     = if ($null -ne $baselinePath) { [System.IO.Path]::GetFileName($baselinePath) } else { $null }
    }
    results       = $results.ToArray()
}

$failures = New-Object System.Collections.ArrayList
foreach ($result in $results) {
    if ($null -ne $result.passed -and -not $result.passed) {
        [void]$failures.Add($result.scenario)
    }
}
$report | Add-Member -NotePropertyName "summary" -NotePropertyValue ([pscustomobject]@{
    passed   = ($failures.Count -eq 0)
    failures = $failures.ToArray()
})

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$baseName = "$stamp-$Label"
$jsonPath = Join-Path $outDir "$baseName.json"
$mdPath = Join-Path $outDir "$baseName.md"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($jsonPath, ($report | ConvertTo-Json -Depth 10), $utf8NoBom)

$md = New-Object System.Collections.ArrayList
[void]$md.Add("# Build Benchmark: $Label")
[void]$md.Add("")
[void]$md.Add("- Generated: $generatedAt")
[void]$md.Add("- Commit: $($report.commit)")
[void]$md.Add("- Machine: $($report.machine.cpu) / $($report.machine.cores) cores / $($report.machine.ramGb) GB")
[void]$md.Add("- Profile: codegen-units=$($report.profile.codegenUnits), lto=$($report.profile.lto), opt-level=$($report.profile.optLevel), strip=$($report.profile.strip)")
[void]$md.Add("- Baseline: $(if ($null -ne $baselinePath) { [System.IO.Path]::GetFileName($baselinePath) } else { 'none' })")
[void]$md.Add("")
[void]$md.Add("| Scenario | Runs (s) | Median (s) | Budget | Passed |")
[void]$md.Add("|----------|----------|------------|--------|--------|")
foreach ($result in $results) {
    $runsText = ($result.runsMs | ForEach-Object { [Math]::Round($_ / 1000.0, 2) }) -join ", "
    if ($result.scenario -eq "clean") {
        if ($null -ne $result.ratioVsBaseline) {
            $budgetText = "ratio $($result.ratioVsBaseline) <= 0.7"
        } else {
            $budgetText = "n/a (no baseline)"
        }
    } elseif ($result.scenario -eq "no-change") {
        $budgetText = "$([Math]::Round($budgets.noChangeMs / 1000.0, 0))s"
    } elseif ($result.scenario -eq "frontend") {
        $budgetText = "$([Math]::Round($budgets.frontendMs / 1000.0, 0))s"
    } else {
        $budgetText = "$([Math]::Round($budgets.rustMs / 1000.0, 0))s"
    }
    $passedText = if ($null -eq $result.passed) { "n/a" } elseif ($result.passed) { "PASS" } else { "FAIL" }
    [void]$md.Add("| $($result.scenario) | $runsText | $([Math]::Round($result.medianMs / 1000.0, 2)) | $budgetText | $passedText |")
}
if ($phaseSample) {
    [void]$md.Add("")
    [void]$md.Add("Phase sample: frontend=$([Math]::Round($phaseSample.frontendMs / 1000.0, 2))s, rust=$([Math]::Round($phaseSample.rustMs / 1000.0, 2))s")
}
[void]$md.Add("")
[void]$md.Add("Summary: $(if ($report.summary.passed) { 'PASS' } else { 'FAIL (' + ($report.summary.failures -join ', ') + ')' })")
[System.IO.File]::WriteAllText($mdPath, ($md -join "`n"), $utf8NoBom)

Write-Host ""
Write-Host "报告已写入: $jsonPath" -ForegroundColor Green
Write-Host "摘要已写入: $mdPath" -ForegroundColor Green
if (-not $report.summary.passed) {
    Write-Host "未达预算: $($report.summary.failures -join ', ')" -ForegroundColor Yellow
}
if ($Enforce -and -not $report.summary.passed) {
    exit 1
}
exit 0