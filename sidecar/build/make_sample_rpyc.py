#!/usr/bin/env python3
"""Генератор синтетического, но валидного .rpyc (формат Ren'Py 8 / RENPY RPC2).

Используется для проверки sidecar-бинарника rpyedit-unrpyc без настоящей игры:
в репо нет образцов .rpyc, а этот скрипт собирает минимальный AST средствами
самого unrpyc_lib (fake-классы из decompiler/magic.py) и упаковывает его в
структуру RENPY RPC2 (zlib + pickle), как это делает ren'py.

Сгенерированный файл содержит эквивалент скрипта:

    label start:
        "Hello, world!"
        e "Hi there."
        return

Запуск:
    python sidecar/build/make_sample_rpyc.py [out_dir]

Результат: <out_dir>/sample.rpyc; декомпиляция sidecar'ом должна дать
sample.rpy с текстами выше и статус {"status": "ok"}.
"""

import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve()
SIDECAR = HERE.parent.parent / "unrpyc"
sys.path.insert(0, str(SIDECAR))
sys.path.insert(0, str(SIDECAR / "unrpyc_lib"))

import decompiler.renpycompat  # noqa: E402,F401 (монтирует fake-пакет renpy)
from decompiler import magic  # noqa: E402

FILENAME = "game/script.rpy"


def node(kind: str, **attrs):
    """Экземпляр fake-класса renpy.ast.<kind> с заданными атрибутами."""
    attrs.setdefault("filename", FILENAME)

    def _reduce(self):
        return (self.__class__, (), self.__dict__)

    cls = type(kind, (magic.FakeStrict,),
               {"__module__": "renpy.ast", "__reduce__": _reduce})
    obj = cls.__new__(cls)
    obj.__dict__.update(attrs)
    return obj


def build_stmts() -> list:
    say_narration = node(
        "Say", who=None, what="Hello, world!", with_=None, interact=True,
        attributes=None, temporary_attributes=None, identifier=None,
        arguments=None, linenumber=2,
    )
    say_dialogue = node(
        "Say", who="e", what="Hi there.", with_=None, interact=True,
        attributes=None, temporary_attributes=None, identifier=None,
        arguments=None, linenumber=3,
    )
    ret = node("Return", expression=None, linenumber=4)
    label = node(
        "Label", name="start", parameters=None,
        block=[say_narration, say_dialogue, ret], linenumber=1,
    )
    return [label]


def pack_rpyc_v2(blob: bytes) -> bytes:
    """Структура RENPY RPC2: magic, таблица слотов (slot, start, length),
    терминатор slot=0, затем данные слота 1 (zlib-сжатый pickle)."""
    compressed = zlib.compress(blob)
    header = b"RENPY RPC2"
    data_start = len(header) + 2 * 12  # одна запись + терминатор
    table = struct.pack("III", 1, data_start, len(compressed))
    table += struct.pack("III", 0, 0, 0)
    return header + table + compressed


def main() -> int:
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    out_dir.mkdir(parents=True, exist_ok=True)

    # Первый элемент кортежа (digest) unrpyc игнорирует.
    # Протокол по умолчанию (5): в magic.safe_dumps при proto<4 сломана ветка
    # GLOBAL на Python 3, а сам unrpyc тоже использует HIGHEST_PROTOCOL.
    blob = magic.safe_dumps((None, build_stmts()))
    out = out_dir / "sample.rpyc"
    out.write_bytes(pack_rpyc_v2(blob))
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
