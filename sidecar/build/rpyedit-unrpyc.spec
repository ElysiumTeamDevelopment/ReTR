# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller-спек sidecar-декомпилятора unrpyc (Фаза 3, ARCH §2/§6.5).

Запуск (из корня репозитория):
    python -m PyInstaller sidecar/build/rpyedit-unrpyc.spec

Результат: sidecar/build/dist/rpyedit-unrpyc-<target-triple>[.exe];
build.ps1/build.sh копируют его в src-tauri/sidecar/ (externalBin Tauri).
"""

import platform
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

HERE = Path(SPECPATH).resolve()          # sidecar/build
SIDECAR = HERE.parent / "unrpyc"         # sidecar/unrpyc
ENTRY = SIDECAR / "rpyedit_unrpyc.py"


def target_triple() -> str:
    machine = platform.machine().lower()
    if sys.platform == "win32":
        return "x86_64-pc-windows-msvc" if machine in ("amd64", "x86_64") else f"{machine}-pc-windows-msvc"
    if sys.platform == "darwin":
        arch = "aarch64" if machine == "arm64" else machine
        return f"{arch}-apple-darwin"
    arch = "x86_64" if machine in ("amd64", "x86_64") else machine
    return f"{arch}-unknown-linux-gnu"


TRIPLE = target_triple()
EXT = ".exe" if sys.platform == "win32" else ""

hiddenimports = collect_submodules("decompiler") + ["deobfuscate", "unrpyc"]

a = Analysis(
    [str(ENTRY)],
    pathex=[str(SIDECAR), str(SIDECAR / "unrpyc_lib")],
    binaries=[],
    datas=[],
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name=f"rpyedit-unrpyc-{TRIPLE}{EXT}",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,  # нужен stdout для JSON-протокола
    disable_windowed_traceback=False,
)
