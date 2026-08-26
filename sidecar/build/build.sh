#!/usr/bin/env bash
# Сборка sidecar-бинарника unrpyc для Linux/macOS (Фаза 3).
# Требует Python 3.9+. Результат копируется в src-tauri/sidecar/ (externalBin).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
SPEC="$SCRIPT_DIR/rpyedit-unrpyc.spec"

PY="$(command -v python3 || command -v python || true)"
if [ -z "$PY" ]; then
  echo "Python не найден в PATH (нужен 3.9+ для сборки sidecar)." >&2
  exit 1
fi
echo "Используется Python: $PY"

if ! "$PY" -m pip show pyinstaller >/dev/null 2>&1; then
  echo "Устанавливаю PyInstaller..."
  "$PY" -m pip install --quiet pyinstaller
fi

cd "$REPO_ROOT"
"$PY" -m PyInstaller --noconfirm --clean \
  --distpath "sidecar/build/dist" --workpath "sidecar/build/work" "$SPEC"

BINARY="$(find "$SCRIPT_DIR/dist" -maxdepth 1 -name 'rpyedit-unrpyc-*' -type f | head -n 1)"
if [ -z "$BINARY" ]; then
  echo "Бинарник не найден в $SCRIPT_DIR/dist." >&2
  exit 1
fi

DEST_DIR="$REPO_ROOT/src-tauri/sidecar"
mkdir -p "$DEST_DIR"
cp -f "$BINARY" "$DEST_DIR/$(basename "$BINARY")"
echo "Готово: $DEST_DIR/$(basename "$BINARY")"
