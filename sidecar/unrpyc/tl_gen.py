"""ReTR — генератор game/tl/<lang>/*.rpy и context.json напрямую из AST .rpyc (RETR_ARCH §3.1).

Алгоритм вычисления `tl_id` точно повторяет Ren'Py (`Restructurer` / `Say.get_code` / MD5[:8]),
проверен на реальных модах Ren'Py 6/7/8.3+.

Поддерживает merge-семантику: существующие переводы в `out_dir` никогда не затираются;
дописываются только отсутствующие блоки `translate <lang> <id>:` и новые `old`/`new`.
"""

from __future__ import annotations

import ast as py_ast
import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import unrpyc
from decompiler.renpycompat import renpy
from decompiler.util import encode_say_string, reconstruct_arginfo, say_get_code

# --- Утилиты нормализации и парсинга существующих tl-файлов ---

_RE_EXISTING_TL_BLOCK = re.compile(
    r"^\s*translate\s+(\S+)\s+([A-Za-z0-9_]+)\s*:", re.MULTILINE
)
_RE_EXISTING_OLD = re.compile(
    r'^\s*old\s+"((?:\\.|[^"\\])*)"', re.MULTILINE
)


def _unescape_rpy_string(raw: str) -> str:
    out: list[str] = []
    i = 0
    n = len(raw)
    while i < n:
        c = raw[i]
        if c == "\\" and i + 1 < n:
            nxt = raw[i + 1]
            if nxt == "\\":
                out.append("\\")
            elif nxt == '"':
                out.append('"')
            elif nxt == "n":
                out.append("\n")
            elif nxt == "t":
                out.append("\t")
            else:
                out.append("\\")
                out.append(nxt)
            i += 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def _renpy_p_normalize(text: str) -> str:
    """Повторяет нормализацию пробелов и абзацев из renpy._p()."""
    lines = [line.strip() for line in text.splitlines()]
    # Убираем ведущие/хвостовые пустые строки
    while lines and not lines[0]:
        lines.pop(0)
    while lines and not lines[-1]:
        lines.pop()
    paragraphs: list[str] = []
    cur: list[str] = []
    for line in lines:
        if not line:
            if cur:
                paragraphs.append(" ".join(cur))
                cur = []
        else:
            cur.append(line)
    if cur:
        paragraphs.append(" ".join(cur))
    return "\n\n".join(paragraphs)


def _say_stub_code(node: Any, inmenu: bool = False) -> str:
    """Генерирует пустую строку-заглушку для translate-блока (как Ren'Py)."""
    rv: list[str] = []
    who = getattr(node, "who", None)
    if who:
        rv.append(who)
    attributes = getattr(node, "attributes", None)
    if attributes is not None:
        rv.extend(attributes)
    temporary_attributes = getattr(node, "temporary_attributes", None)
    if temporary_attributes is not None:
        rv.append("@")
        rv.extend(temporary_attributes)
    rv.append('""')
    interact = getattr(node, "interact", True)
    if not interact and not inmenu:
        rv.append("nointeract")
    arguments = getattr(node, "arguments", None)
    if arguments is not None:
        rv.append(reconstruct_arginfo(arguments))
    with_ = getattr(node, "with_", None)
    if with_:
        rv.append("with")
        rv.append(with_)
    return " ".join(rv)


def _format_imspec(imspec: Any) -> str:
    if not imspec:
        return ""
    if isinstance(imspec, (tuple, list)) and imspec:
        name = imspec[0]
        if isinstance(name, (tuple, list)):
            return " ".join(str(x) for x in name)
        return str(name)
    return str(imspec)


def _scan_existing_tl(out_dir: Path, lang: str) -> tuple[set[str], set[str]]:
    """Собирает уже существующие tl_id и old-строки в out_dir, чтобы не затирать переводы."""
    existing_ids: set[str] = set()
    existing_strings: set[str] = set()
    if not out_dir.exists():
        return existing_ids, existing_strings

    for rpy in sorted(out_dir.rglob("*.rpy")):
        if rpy.name in ("zz_retr_bootstrap.rpy", "zz_retr_dev.rpy"):
            continue
        try:
            text = rpy.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for m in _RE_EXISTING_TL_BLOCK.finditer(text):
            if m.group(1) == lang and m.group(2) != "strings":
                existing_ids.add(m.group(2))
        for m in _RE_EXISTING_OLD.finditer(text):
            existing_strings.add(_unescape_rpy_string(m.group(1)))
    return existing_ids, existing_strings


def _extract_python_translatables_and_chars(
    source: str,
    rel_file: str,
    base_line: int,
    out_strings: list[tuple[str, int, str]],
    out_chars: dict[str, dict[str, Any]],
    string_vars: dict[str, str],
    scene_label: str | None,
    define_var: str | None = None,
) -> None:
    """Извлекает _("..."), __("..."), _p("...") и Character("...") из Python-кода/выражений."""
    if not source or not isinstance(source, str):
        return
    src = source.strip()
    if not src:
        return

    tree = None
    for mode in ("eval", "exec"):
        try:
            tree = py_ast.parse(src, mode=mode)
            break
        except SyntaxError:
            continue
    if tree is None:
        return

    def _string_const(node: py_ast.AST) -> str | None:
        if isinstance(node, py_ast.Constant) and isinstance(node.value, str):
            return node.value
        return None

    def _extract_char_name(call: py_ast.Call) -> tuple[str | None, bool]:
        """Возвращает (имя_или_переменная, is_dynamic)."""
        fn_name = call.func.id if isinstance(call.func, py_ast.Name) else ""
        is_dyn = fn_name == "DynamicCharacter" or any(
            kw.arg == "dynamic"
            and isinstance(kw.value, py_ast.Constant)
            and kw.value.value is True
            for kw in call.keywords
        )
        arg = None
        if call.args:
            arg = call.args[0]
        else:
            for kw in call.keywords:
                if kw.arg == "name":
                    arg = kw.value
                    break
        if arg is None:
            return None, is_dyn
        s = _string_const(arg)
        if s is not None:
            return s, is_dyn
        # Character(_("Sayori"), ...)
        if (
            isinstance(arg, py_ast.Call)
            and isinstance(arg.func, py_ast.Name)
            and arg.func.id in ("_", "__")
            and arg.args
        ):
            return _string_const(arg.args[0]), is_dyn
        return None, is_dyn

    def _is_char_call(node: py_ast.AST) -> py_ast.Call | None:
        if isinstance(node, py_ast.Call):
            if isinstance(node.func, py_ast.Name) and node.func.id in (
                "Character",
                "DynamicCharacter",
                "ADVCharacter",
                "NVLCharacter",
            ):
                return node
        return None

    # Если это RHS `define s = Character("Sayori", ...)` или `default s_name = "Sayori"`
    expr_body = None
    if isinstance(tree, py_ast.Expression):
        expr_body = tree.body
    elif (
        isinstance(tree, py_ast.Module)
        and len(tree.body) == 1
        and isinstance(tree.body[0], py_ast.Expr)
    ):
        expr_body = tree.body[0].value

    if define_var and expr_body is not None:
        str_val = _string_const(expr_body)
        if str_val is not None:
            string_vars[define_var] = str_val
        elif (
            isinstance(expr_body, py_ast.Call)
            and isinstance(expr_body.func, py_ast.Name)
            and expr_body.func.id in ("_", "__")
            and expr_body.args
        ):
            sv = _string_const(expr_body.args[0])
            if sv is not None:
                string_vars[define_var] = sv

        cc = _is_char_call(expr_body)
        if cc is not None:
            cname, is_dyn = _extract_char_name(cc)
            if cname and define_var not in out_chars:
                out_chars[define_var] = {
                    "tag": define_var,
                    "original_name": cname,
                    "dynamic_var": cname if is_dyn else None,
                    "source_file": rel_file,
                }

    for node in py_ast.walk(tree):
        # Присваивания в python-блоке: `s = Character("Sayori")`
        if isinstance(node, py_ast.Assign) and len(node.targets) == 1:
            tgt = node.targets[0]
            if isinstance(tgt, py_ast.Name):
                sv = _string_const(node.value)
                if sv is not None and tgt.id not in string_vars:
                    string_vars[tgt.id] = sv
                cc = _is_char_call(node.value)
                if cc is not None:
                    cname, is_dyn = _extract_char_name(cc)
                    if cname and tgt.id not in out_chars:
                        out_chars[tgt.id] = {
                            "tag": tgt.id,
                            "original_name": cname,
                            "dynamic_var": cname if is_dyn else None,
                            "source_file": rel_file,
                        }

        # Вызовы _("..."), __("..."), _p("...")
        if isinstance(node, py_ast.Call) and isinstance(node.func, py_ast.Name):
            fn = node.func.id
            if fn in ("_", "__", "_p") and node.args:
                val = _string_const(node.args[0])
                if val is not None and val != "":
                    if fn == "_p":
                        val = _renpy_p_normalize(val)
                    ln = base_line + getattr(node, "lineno", 1) - 1
                    out_strings.append((val, ln, scene_label or ""))


@dataclass
class DialogueBlock:
    tl_id: str
    source_file: str
    line: int
    comment_lines: list[str]
    stub_lines: list[str]
    scene_label: str | None
    block_kind: str
    speaker_tag: str | None
    speaker_attrs: list[str]
    stage_directions: list[str]


@dataclass
class StringItem:
    old: str
    source_file: str
    line: int
    scene_label: str | None
    block_kind: str  # "choice" | "string"
    stage_directions: list[str]


@dataclass
class FileExtraction:
    rel_rpy: str
    dialogues: list[DialogueBlock] = field(default_factory=list)
    strings: list[StringItem] = field(default_factory=list)


class TlGenerator:
    """Извлекает диалоги, строки и сценарный контекст из набора .rpyc файлов."""

    def __init__(self, lang: str) -> None:
        self.lang = lang
        self.seen_identifiers: set[str] = set()
        self.seen_strings: set[str] = set()
        self.characters: dict[str, dict[str, Any]] = {}
        self.string_vars: dict[str, str] = {}
        self.context_entries: dict[str, dict[str, Any]] = {}
        self.context_strings: dict[str, dict[str, Any]] = {}

    def resolved_characters(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for tag in sorted(self.characters):
            item = dict(self.characters[tag])
            dyn = item.pop("dynamic_var", None)
            if dyn and dyn in self.string_vars:
                item["original_name"] = self.string_vars[dyn]
            out.append(item)
        return out

    def _unique_identifier(self, label: str | None, digest: str) -> str:
        if label is None:
            base = digest
        else:
            base = label.replace(".", "_") + "_" + digest
        i = 0
        suffix = ""
        while base + suffix in self.seen_identifiers:
            i += 1
            suffix = f"_{i}"
        ident = base + suffix
        self.seen_identifiers.add(ident)
        return ident

    def process_ast(self, ast_nodes: list[Any], rel_rpy: str) -> FileExtraction:
        extraction = FileExtraction(rel_rpy=rel_rpy)
        cur_label: str | None = None
        alt_label: str | None = None
        directions: list[str] = []

        def push_dir(text: str) -> None:
            text = text.strip()
            if not text:
                return
            directions.append(text)
            if len(directions) > 6:
                del directions[:-6]

        def record_string(
            old: str,
            line: int,
            scene_label: str | None,
            block_kind: str,
            dirs_snapshot: list[str],
        ) -> None:
            if not old:
                return
            if old not in self.context_strings:
                self.context_strings[old] = {
                    "source_file": rel_rpy,
                    "line": line,
                    "scene_label": scene_label,
                    "block_kind": block_kind,
                    "stage_directions": dirs_snapshot,
                }
            if old not in self.seen_strings:
                self.seen_strings.add(old)
                extraction.strings.append(
                    StringItem(
                        old=old,
                        source_file=rel_rpy,
                        line=line,
                        scene_label=scene_label,
                        block_kind=block_kind,
                        stage_directions=dirs_snapshot,
                    )
                )

        def walk_sl(node: Any, screen_name: str | None) -> None:
            if node is None:
                return
            loc = getattr(node, "location", None)
            ln = loc[1] if isinstance(loc, (tuple, list)) and len(loc) >= 2 else 1
            raw_strs: list[tuple[str, int, str]] = []

            for pos in getattr(node, "positional", None) or ():
                if isinstance(pos, str):
                    _extract_python_translatables_and_chars(
                        pos, rel_rpy, ln, raw_strs, self.characters, self.string_vars, screen_name
                    )
            for kw_name, kw_expr in getattr(node, "keyword", None) or ():
                if isinstance(kw_expr, str):
                    _extract_python_translatables_and_chars(
                        kw_expr,
                        rel_rpy,
                        ln,
                        raw_strs,
                        self.characters,
                        self.string_vars,
                        screen_name,
                    )
            for code in (getattr(node, "code", None),):
                if code is not None and hasattr(code, "source"):
                    _extract_python_translatables_and_chars(
                        str(code.source),
                        rel_rpy,
                        ln,
                        raw_strs,
                        self.characters,
                        self.string_vars,
                        screen_name,
                    )
            for val, sln, slabel in raw_strs:
                record_string(val, sln, slabel or screen_name, "string", [])

            for child in getattr(node, "children", None) or ():
                walk_sl(child, screen_name)
            for entry in getattr(node, "entries", None) or ():
                if isinstance(entry, (tuple, list)) and len(entry) >= 2:
                    if isinstance(entry[0], str):
                        cond_strs: list[tuple[str, int, str]] = []
                        _extract_python_translatables_and_chars(
                            entry[0],
                            rel_rpy,
                            ln,
                            cond_strs,
                            self.characters,
                            self.string_vars,
                            screen_name,
                        )
                        for val, sln, slabel in cond_strs:
                            record_string(val, sln, slabel or screen_name, "string", [])
                    walk_sl(entry[1], screen_name)
            block = getattr(node, "block", None)
            if block is not None and not isinstance(block, list):
                walk_sl(block, screen_name)

        def walk_nodes(nodes: list[Any]) -> None:
            nonlocal cur_label, alt_label, directions
            group: list[Any] = []

            def flush() -> None:
                nonlocal group
                if not group:
                    return
                md5 = hashlib.md5()
                explicit: str | None = None
                comment_lines: list[str] = []
                stub_lines: list[str] = []

                primary_say: Any = None
                for n in group:
                    if isinstance(n, renpy.ast.Say):
                        primary_say = n
                        if getattr(n, "explicit_identifier", False) and getattr(
                            n, "identifier", None
                        ):
                            explicit = n.identifier
                        code = say_get_code(n)
                        comment_lines.append(code)
                        stub_lines.append(_say_stub_code(n))
                        md5.update(code.encode("utf-8") + b"\r\n")
                    elif isinstance(n, renpy.ast.UserStatement):
                        code = n.line
                        comment_lines.append(code)
                        stub_lines.append(code)
                        md5.update(code.encode("utf-8") + b"\r\n")

                if not comment_lines:
                    group = []
                    return

                if explicit:
                    ident = explicit
                    self.seen_identifiers.add(ident)
                else:
                    digest = md5.hexdigest()[:8]
                    ident = self._unique_identifier(cur_label, digest)
                    if alt_label is not None:
                        self._unique_identifier(alt_label, digest)

                first_node = group[0]
                line_no = getattr(first_node, "linenumber", 1) or 1
                who = getattr(primary_say, "who", None) if primary_say else None
                attrs_raw = getattr(primary_say, "attributes", None) if primary_say else None
                temp_raw = (
                    getattr(primary_say, "temporary_attributes", None)
                    if primary_say
                    else None
                )
                speaker_attrs = list(attrs_raw or ()) + list(temp_raw or ())
                block_kind = "dialogue" if who else "narration"
                dirs_snapshot = list(directions)

                self.context_entries[ident] = {
                    "source_file": rel_rpy,
                    "line": line_no,
                    "scene_label": cur_label,
                    "block_kind": block_kind,
                    "speaker_tag": who,
                    "speaker_attrs": speaker_attrs,
                    "stage_directions": dirs_snapshot,
                }
                extraction.dialogues.append(
                    DialogueBlock(
                        tl_id=ident,
                        source_file=rel_rpy,
                        line=line_no,
                        comment_lines=comment_lines,
                        stub_lines=stub_lines,
                        scene_label=cur_label,
                        block_kind=block_kind,
                        speaker_tag=who,
                        speaker_attrs=speaker_attrs,
                        stage_directions=dirs_snapshot,
                    )
                )
                group = []

            for n in nodes:
                # 1. Пропускаем уже существующие translate-блоки в исходнике
                if isinstance(n, renpy.ast.Translate):
                    flush()
                    continue

                # 2. Label — обновляет текущую сцену и сбрасывает буфер ремарок
                if isinstance(n, renpy.ast.Label):
                    flush()
                    lname = getattr(n, "name", None) or getattr(n, "_name", None)
                    if lname and not getattr(n, "hide", False):
                        if lname.startswith("_"):
                            alt_label = lname
                        else:
                            cur_label = lname
                            alt_label = None
                            directions = []
                    walk_nodes(n.block)
                    continue

                # 3. Сценарные ремарки (контекст для агента)
                if isinstance(n, renpy.ast.Scene):
                    flush()
                    spec = _format_imspec(getattr(n, "imspec", None))
                    if spec:
                        push_dir(f"scene {spec}")
                    continue
                if isinstance(n, renpy.ast.Show):
                    flush()
                    spec = _format_imspec(getattr(n, "imspec", None))
                    if spec:
                        push_dir(f"show {spec}")
                    continue
                if isinstance(n, renpy.ast.Hide):
                    flush()
                    spec = _format_imspec(getattr(n, "imspec", None))
                    if spec:
                        push_dir(f"hide {spec}")
                    continue
                if isinstance(n, renpy.ast.With):
                    flush()
                    expr = getattr(n, "expr", None)
                    if expr and str(expr) != "None":
                        push_dir(f"with {expr}")
                    continue

                # 4. Define / Default / Python — ищем Character(...) и _("...")
                if isinstance(n, (renpy.ast.Define, renpy.ast.Default)):
                    flush()
                    code_obj = getattr(n, "code", None)
                    src = str(code_obj.source) if code_obj and hasattr(code_obj, "source") else ""
                    var_name = getattr(n, "varname", None)
                    ln = getattr(n, "linenumber", 1) or 1
                    raw_strs: list[tuple[str, int, str]] = []
                    _extract_python_translatables_and_chars(
                        src,
                        rel_rpy,
                        ln,
                        raw_strs,
                        self.characters,
                        self.string_vars,
                        cur_label,
                        define_var=var_name,
                    )
                    for val, sln, slabel in raw_strs:
                        record_string(val, sln, slabel or cur_label, "string", [])
                    continue

                if isinstance(n, (renpy.ast.Python, renpy.ast.EarlyPython)):
                    flush()
                    code_obj = getattr(n, "code", None)
                    src = str(code_obj.source) if code_obj and hasattr(code_obj, "source") else ""
                    ln = getattr(n, "linenumber", 1) or 1
                    raw_strs = []
                    _extract_python_translatables_and_chars(
                        src,
                        rel_rpy,
                        ln,
                        raw_strs,
                        self.characters,
                        self.string_vars,
                        cur_label,
                    )
                    for val, sln, slabel in raw_strs:
                        record_string(val, sln, slabel or cur_label, "string", [])
                    continue

                # 5. Screen (SL2)
                if isinstance(n, renpy.ast.Screen):
                    flush()
                    scr = getattr(n, "screen", None)
                    scr_name = getattr(scr, "name", None) if scr is not None else None
                    walk_sl(scr, f"screen:{scr_name}" if scr_name else None)
                    continue

                # 6. Рекурсивные контейнеры
                if isinstance(n, (renpy.ast.Init, renpy.ast.While, renpy.ast.TranslateBlock)):
                    flush()
                    walk_nodes(n.block)
                    continue

                if isinstance(n, renpy.ast.If):
                    flush()
                    for entry in n.entries:
                        walk_nodes(entry[1])
                    continue

                if isinstance(n, renpy.ast.Menu):
                    flush()
                    menu_line = getattr(n, "linenumber", 1) or 1
                    dirs_snapshot = list(directions)
                    for item in n.items:
                        caption, _cond, block = item[0], item[1], item[2]
                        if block is not None:
                            if isinstance(caption, str) and caption:
                                record_string(
                                    caption, menu_line, cur_label, "choice", dirs_snapshot
                                )
                            walk_nodes(block)
                    continue

                # 7. Say и UserStatement
                if isinstance(n, renpy.ast.Say):
                    group.append(n)
                    flush()
                    continue

                if getattr(n, "translatable", False):
                    group.append(n)
                    continue

                if isinstance(n, renpy.ast.UserStatement):
                    flush()
                    uline = getattr(n, "line", "") or ""
                    low = uline.strip().lower()
                    if low.startswith(("play ", "stop ", "queue ")):
                        push_dir(uline.strip())
                    continue

                flush()

            flush()

        walk_nodes(ast_nodes)
        return extraction


def _render_new_tl_chunks(
    lang: str,
    extraction: FileExtraction,
    existing_ids: set[str],
    existing_strings: set[str],
) -> tuple[str, int, int]:
    """Формирует текст новых translate-блоков и strings (без затирания существующих)."""
    parts: list[str] = []
    added_dialogues = 0
    added_strings = 0

    for dlg in extraction.dialogues:
        if dlg.tl_id in existing_ids:
            continue
        existing_ids.add(dlg.tl_id)
        block_lines = [
            f"# {dlg.source_file}:{dlg.line}",
            f"translate {lang} {dlg.tl_id}:",
            "",
        ]
        for c_line in dlg.comment_lines:
            block_lines.append(f"    # {c_line}")
        for s_line in dlg.stub_lines:
            block_lines.append(f"    {s_line}")
        parts.append("\n".join(block_lines) + "\n")
        added_dialogues += 1

    new_strings = [s for s in extraction.strings if s.old not in existing_strings]
    if new_strings:
        str_lines = [f"translate {lang} strings:", ""]
        for item in new_strings:
            existing_strings.add(item.old)
            str_lines.append(f"    # {item.source_file}:{item.line}")
            str_lines.append(f"    old {encode_say_string(item.old)}")
            str_lines.append('    new ""')
            str_lines.append("")
            added_strings += 1
        parts.append("\n".join(str_lines))

    return "\n".join(parts), added_dialogues, added_strings


def generate_tl_for_files(
    rpyc_files: list[Path] | list[tuple[str, Path]],
    source_root: Path | None,
    lang: str,
    out_dir: Path | None,
    context_out: Path | None,
    try_harder: bool = False,
) -> list[dict[str, Any]]:
    """Генерирует/мерджит `tl/<lang>/*.rpy` и/или `context.json` по списку `.rpyc`.

    Элементы `rpyc_files` могут быть либо `Path` (относительный путь считается от `source_root`),
    либо кортежами `(rel_path, Path)` (из `--files-manifest`, когда часть `.rpyc` в `game/`,
    а часть в `.retr/cache/unpacked/`).
    """
    source_root_resolved = source_root.resolve() if source_root is not None else None
    existing_ids, existing_strings = (
        _scan_existing_tl(out_dir, lang) if out_dir is not None else (set(), set())
    )
    gen = TlGenerator(lang=lang)
    results: list[dict[str, Any]] = []

    normalized_items: list[tuple[Path, Path]] = []
    for item in rpyc_files:
        if isinstance(item, tuple):
            rel_str, p = item
            rel_p = Path(rel_str.replace("\\", "/"))
            normalized_items.append((rel_p, p))
        else:
            p = item
            resolved = p.resolve()
            if source_root_resolved is not None:
                try:
                    rel_p = resolved.relative_to(source_root_resolved)
                except ValueError:
                    rel_p = Path(resolved.name)
            else:
                rel_p = Path(resolved.name)
            normalized_items.append((rel_p, p))

    # Детерминированный порядок (относительный путь) — как у Ren'Py.
    normalized_items.sort(key=lambda pair: pair[0].as_posix().lower())

    for rel, rpyc_path in normalized_items:
        resolved = rpyc_path.resolve()
        rel_posix = rel.with_suffix(".rpy").as_posix()

        # Не обрабатываем файлы, уже лежащие внутри tl/ (это переводы, а не исходники).
        rel_parts_lower = [p.lower() for p in rel.parts]
        if "tl" in rel_parts_lower:
            results.append(
                {
                    "file": str(rpyc_path),
                    "status": "skipped",
                    "error": None,
                    "out": "tl directory skipped",
                    "dialogues_added": 0,
                    "strings_added": 0,
                }
            )
            continue

        ctx = unrpyc.Context()
        try:
            ast_nodes = unrpyc.get_ast(resolved, try_harder, ctx)
            extraction = gen.process_ast(ast_nodes, rel_posix)
            added_d = 0
            added_s = 0
            if out_dir is not None:
                chunk, added_d, added_s = _render_new_tl_chunks(
                    lang, extraction, existing_ids, existing_strings
                )
                if chunk:
                    target = out_dir / rel.with_suffix(".rpy")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    if target.exists():
                        existing_text = target.read_text(encoding="utf-8", errors="replace")
                        sep = "\n\n" if existing_text and not existing_text.endswith("\n\n") else ""
                        if existing_text and not existing_text.endswith("\n"):
                            sep = "\n\n"
                        elif existing_text.endswith("\n") and not existing_text.endswith("\n\n"):
                            sep = "\n"
                        with target.open("a", encoding="utf-8", newline="\n") as fh:
                            fh.write(sep + chunk)
                    else:
                        with target.open("w", encoding="utf-8", newline="\n") as fh:
                            fh.write(f"# Generated by ReTR\n\n{chunk}")
            results.append(
                {
                    "file": str(rpyc_path),
                    "status": "ok",
                    "error": None,
                    "out": None,
                    "dialogues_total": len(extraction.dialogues),
                    "strings_total": len(extraction.strings),
                    "dialogues_added": added_d,
                    "strings_added": added_s,
                }
            )
        except Exception as exc:  # noqa: BLE001
            results.append(
                {
                    "file": str(rpyc_path),
                    "status": "error",
                    "error": str(exc),
                    "out": "\n".join(ctx.log_contents) if ctx.log_contents else None,
                    "dialogues_added": 0,
                    "strings_added": 0,
                }
            )

    if context_out is not None:
        context_out.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": 1,
            "lang": lang,
            "characters": gen.resolved_characters(),
            "entries": gen.context_entries,
            "strings": gen.context_strings,
        }
        context_out.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    return results
