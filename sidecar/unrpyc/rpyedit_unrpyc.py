#!/usr/bin/env python3
"""rpyEdit — sidecar-обёртка unrpyc (ARCH §6.5, урок legacy №11).

Запускается Rust-бэкендом на каждый файл:

    rpyedit-unrpyc --json [--clobber] [--try-harder] <file.rpyc> [<file.rpyc> ...]

Протокол: на каждый файл в stdout печатается ровно одна JSON-строка:

    {"file": "...", "status": "ok"|"skipped"|"error", "error": null|"...", "out": null|"..."}

Весь прочий вывод (логи unrpyc) уходит в stderr — stdout зарезервирован под JSON.
Код возврата: 0 — без ошибок, 1 — были ошибки, 2 — неверные аргументы.

`unrpyc_lib` (копия unrpyc v2.0.2 из legacy) лежит рядом и подключается без
runpy-хаков (sys.argv/chdir/подмена stdout), как это делал legacy.
"""

import argparse
import contextlib
import json
import sys
import traceback
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_LIB = _HERE / "unrpyc_lib"
if str(_LIB) not in sys.path:
    sys.path.insert(0, str(_LIB))

import unrpyc  # noqa: E402  (unrpyc_lib/unrpyc.py)


def process_one(path: Path, clobber: bool, try_harder: bool) -> dict:
    context = unrpyc.Context()
    status = "error"
    error = None
    try:
        # Всё, что unrpyc вдруг напечатает, отправляем в stderr, не в stdout.
        with contextlib.redirect_stdout(sys.stderr):
            unrpyc.decompile_rpyc(path, context, overwrite=clobber, try_harder=try_harder)
        state = context.state
        if state == "ok":
            status = "ok"
        elif state == "skip":
            status = "skipped"
        elif state == "bad_header":
            status = "error"
            error = "bad rpyc header"
        else:
            status = "error"
    except SystemExit:
        status = "error"
        error = "unrpyc exited unexpectedly"
    except Exception as exc:  # noqa: BLE001 — sidecar обязан вернуть статус
        status = "error"
        error = str(exc)
        context.log(traceback.format_exc())

    if error is None and context.error is not None:
        error = str(context.error)

    return {
        "file": str(path),
        "status": status,
        "error": error,
        "out": "\n".join(context.log_contents) if context.log_contents else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(prog="rpyedit-unrpyc")
    parser.add_argument("--json", action="store_true", required=True,
                        help="вывод статуса JSON-строками в stdout")
    parser.add_argument("--clobber", action="store_true",
                        help="перезаписывать существующие .rpy")
    parser.add_argument("--try-harder", action="store_true",
                        help="обход простых обфускаций rpyc")
    parser.add_argument("files", nargs="+", metavar="FILE")
    args = parser.parse_args()

    had_errors = False
    for raw in args.files:
        path = Path(raw)
        try:
            resolved = path.resolve(strict=True)
        except OSError:
            line = {"file": raw, "status": "error", "error": "file not found", "out": None}
            had_errors = True
        else:
            line = process_one(resolved, args.clobber, args.try_harder)
            if line["status"] == "error":
                had_errors = True
        print(json.dumps(line, ensure_ascii=False), flush=True)

    return 1 if had_errors else 0


if __name__ == "__main__":
    sys.exit(main())
