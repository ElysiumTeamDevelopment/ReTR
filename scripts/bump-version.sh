#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <semver-version>" >&2
  exit 1
fi

VERSION="$1"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]]; then
  echo "Invalid SemVer version: $VERSION" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

python3 - "$REPO_ROOT" "$VERSION" <<'PY'
import pathlib, re, sys

root = pathlib.Path(sys.argv[1])
ver = sys.argv[2]

def patch(rel: str, pattern: str, repl: str, count: int = 1) -> None:
    p = root / rel
    raw = p.read_text(encoding="utf-8")
    new, n = re.subn(pattern, repl, raw, count=count, flags=re.MULTILINE)
    if n == 0:
        raise SystemExit(f"Pattern not found in {rel}")
    p.write_text(new, encoding="utf-8")
    print(f"Updated {rel} -> {ver}")

patch("Cargo.toml", r'^(\[workspace\.package\]\r?\nversion\s*=\s*")[^"]+(")', rf'\g<1>{ver}\g<2>')
patch("src-tauri/tauri.conf.json", r'^(\s*"version"\s*:\s*")[^"]+(")', rf'\g<1>{ver}\g<2>')
patch("frontend/package.json", r'^(\s*"version"\s*:\s*")[^"]+(")', rf'\g<1>{ver}\g<2>')

lock = root / "frontend/package-lock.json"
if lock.is_file():
    patch(
        "frontend/package-lock.json",
        r'^(\s*"name"\s*:\s*"retr-frontend",\r?\n\s*"version"\s*:\s*")[^"]+(")',
        rf'\g<1>{ver}\g<2>',
        count=2,
    )
PY

(cd "$REPO_ROOT" && cargo metadata --format-version 1 >/dev/null)
echo "Done. Version bumped to $VERSION."
