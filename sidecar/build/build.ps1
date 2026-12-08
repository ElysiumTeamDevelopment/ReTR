# Builds the unrpyc sidecar binary for Windows (Phase 3).
# Requires Python 3.9+. Output is copied to src-tauri/sidecar/ (externalBin).
# NOTE: keep this file ASCII-only — Windows PowerShell 5.1 reads .ps1 without
# BOM as ANSI and non-ASCII bytes break string parsing.
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$spec = Join-Path $PSScriptRoot "retr-unrpyc.spec"

$py = $null
# PS 5.1 turns native-command stderr into terminating errors when
# $ErrorActionPreference is "Stop", so relax it while probing interpreters.
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    foreach ($candidate in @("python", "py", "python3")) {
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        # Windows ships a Store-alias stub named python/python3 that errors out
        # instead of running; verify the candidate is a real interpreter.
        & $cmd.Source --version *> $null
        if ($LASTEXITCODE -eq 0) { $py = $cmd.Source; break }
    }
} finally {
    $ErrorActionPreference = $prevEap
}
if (-not $py) {
    Write-Error "Python not found in PATH (3.9+ required to build the sidecar)."
    exit 1
}

Push-Location $repoRoot
try {
    $uv = Get-Command "uv" -ErrorAction SilentlyContinue
    if ($uv) {
        Write-Host "Building via uv + pyinstaller..."
        $ErrorActionPreference = "Continue"
        & $uv.Source run --with pyinstaller python -m PyInstaller --noconfirm --clean --distpath "sidecar\build\dist" --workpath "sidecar\build\work" $spec
        $ErrorActionPreference = $prevEap
        if ($LASTEXITCODE -ne 0) { Write-Error "PyInstaller failed."; exit 1 }
    } else {
        Write-Host "Using Python: $py"
        $ErrorActionPreference = "Continue"
        try {
            & $py -m pip show pyinstaller *> $null
            if ($LASTEXITCODE -ne 0) {
                Write-Host "Installing PyInstaller..."
                & $py -m pip install --quiet pyinstaller
                if ($LASTEXITCODE -ne 0) { Write-Error "Failed to install PyInstaller."; exit 1 }
            }
        } finally {
            $ErrorActionPreference = $prevEap
        }
        & $py -m PyInstaller --noconfirm --clean --distpath "sidecar\build\dist" --workpath "sidecar\build\work" $spec
        if ($LASTEXITCODE -ne 0) { Write-Error "PyInstaller failed."; exit 1 }
    }
} finally {
    Pop-Location
}

$dist = Join-Path $PSScriptRoot "dist"
$binary = Get-ChildItem -Path $dist -Filter "retr-unrpyc-*.exe" | Select-Object -First 1
if (-not $binary) { Write-Error "Binary not found in $dist."; exit 1 }

$destDir = Join-Path $repoRoot "src-tauri\sidecar"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null
$dest = Join-Path $destDir $binary.Name
Copy-Item -Force $binary.FullName $dest
Write-Host "Done: $dest"
