# Local Windows quality gate (Constitution Principle V).
# Runs formatting checks, static analysis, all tests, and the frontend build.
# Any failing step exits with a non-zero status.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

function Invoke-GateStep {
    param(
        [string]$Name,
        [scriptblock]$Action
    )
    Write-Host ""
    Write-Host "=== $Name ===" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED: $Name (exit $LASTEXITCODE)" -ForegroundColor Red
        throw "Gate step failed: $Name"
    }
}

try {
    Invoke-GateStep "npm run typecheck" { npm run typecheck }
    Invoke-GateStep "npm test" { npm test }
    Invoke-GateStep "npm run build" { npm run build }
    Invoke-GateStep "cargo fmt --check" {
        cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
    }
    Invoke-GateStep "cargo clippy" {
        cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
    }
    Invoke-GateStep "cargo test" {
        cargo test --manifest-path src-tauri/Cargo.toml
    }
    # SC-002 / SC-001 budgets are asserted against the shipped release build.
    Invoke-GateStep "cargo test (release perf)" {
        cargo test --release --manifest-path src-tauri/Cargo.toml --test perf_render --test perf_scan
    }

    Write-Host ""
    Write-Host "All gate checks passed." -ForegroundColor Green
}
finally {
    Pop-Location
}
