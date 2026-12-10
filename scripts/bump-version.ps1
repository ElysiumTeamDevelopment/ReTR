param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Version
)

$ErrorActionPreference = "Stop"

if ($Version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$') {
    Write-Error "Invalid SemVer version: '$Version' (expected e.g. 1.0.0 or 1.0.0-beta.1)"
    exit 1
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Update-FileRegex {
    param(
        [string]$RelPath,
        [string]$Pattern,
        [string]$Replacement
    )
    $FullPath = Join-Path $RepoRoot $RelPath
    $Raw = [System.IO.File]::ReadAllText($FullPath, $Utf8NoBom)
    $Regex = New-Object System.Text.RegularExpressions.Regex($Pattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)
    if (-not $Regex.IsMatch($Raw)) {
        throw "Pattern not found in $RelPath"
    }
    $Updated = $Regex.Replace($Raw, $Replacement, 1)
    [System.IO.File]::WriteAllText($FullPath, $Updated, $Utf8NoBom)
    Write-Host "Updated $RelPath -> $Version"
}

Update-FileRegex `
    -RelPath "Cargo.toml" `
    -Pattern '^(\[workspace\.package\]\r?\nversion\s*=\s*")[^"]+(")' `
    -Replacement "`${1}$Version`${2}"

Update-FileRegex `
    -RelPath "src-tauri/tauri.conf.json" `
    -Pattern '^(\s*"version"\s*:\s*")[^"]+(")' `
    -Replacement "`${1}$Version`${2}"

Update-FileRegex `
    -RelPath "frontend/package.json" `
    -Pattern '^(\s*"version"\s*:\s*")[^"]+(")' `
    -Replacement "`${1}$Version`${2}"

# Sync package-lock.json root version if present
$PkgLock = Join-Path $RepoRoot "frontend/package-lock.json"
if (Test-Path $PkgLock) {
    $RawLock = [System.IO.File]::ReadAllText($PkgLock, $Utf8NoBom)
    $Regex1 = New-Object System.Text.RegularExpressions.Regex('^(\s*"name"\s*:\s*"retr-frontend",\r?\n\s*"version"\s*:\s*")[^"]+(")', [System.Text.RegularExpressions.RegexOptions]::Multiline)
    $RawLock = $Regex1.Replace($RawLock, "`${1}$Version`${2}", 2)
    [System.IO.File]::WriteAllText($PkgLock, $RawLock, $Utf8NoBom)
    Write-Host "Updated frontend/package-lock.json -> $Version"
}

Write-Host "Running cargo metadata to refresh Cargo.lock..."
Push-Location $RepoRoot
try {
    cargo metadata --format-version 1 > $null
    if ($LASTEXITCODE -ne 0) {
        throw "cargo metadata failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "Done. Version bumped to $Version."
