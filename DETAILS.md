# DETAILS.md — заметки сессий rpyEdit

Детали реализации, важные решения и подводные камни по фазам.
Операционный чек-лист задач — в `TODO.md`.

---

## Заметки сессии (Фаза 2, в работе)

**Сделано (бэкенд завершён и протестирован):**
- `src-tauri/src/error.rs` — `AppError` с кодами ARCH §5; `Serialize` даёт `{ code, message }`;
  в `InvokeError` конвертируется blanket-реализацией Tauri (своя `From` конфликтует — не добавлять).
- `session.rs`, `undo.rs` (глубина 200, группировка EditText ≤1 с, redo-очистка), `settings.rs`
  (схема v2, миграция legacy `~/.rpyedit/settings.json` без ключевых полей).
- Все команды ARCH §5.1/§5.2/§5.5, события `app://doc_meta`, `app://exit_requested`,
  геометрия окна сохраняется при закрытии, CLI-аргументы `*.rpy` открываются при старте.
- Интеграционные тесты: `src-tauri/tests/commands.rs` (12 шт., mock-рантайм Tauri).
  Итого по крейту: 27 тестов зелёные, `clippy -D warnings` и `fmt --check` чистые.

**Важные решения / подводные камни:**
- **IPC-формат — snake_case целиком** (аргументы И ответы). На всех командах стоит
  `#[tauri::command(rename_all = "snake_case")]`. Фронт шлёт `doc_id`, `item_id`, `mode_hint` и т.д.
  Не переводить на camelCase — это осознанное решение для зеркалирования типов Rust (ARCH §5).
- **Windows: тестовые бинарники падали с STATUS_ENTRYPOINT_NOT_FOUND (0xc0000139).**
  Причина: код `tauri::test` тянет импорт `TaskDialogIndirect` из comctl32 v6, который доступен
  только при наличии application manifest (common-controls). У тестовых exe манифеста нет.
  Исправлено в `src-tauri/build.rs` → `embed_test_manifest()` (link-arg `/MANIFEST:EMBED`
  + `/MANIFESTINPUT` для тестов). Не удалять.
- `Settings::default().mode_selection_method = None` (null) — при первом запуске фронт должен
  показать Welcome-диалог выбора auto/manual (как legacy). `open_document` трактует None как auto.
- Save As меняет только `output_path` (исходный `path` не трогается). `doc_save` пишет атомарно
  (`*.tmp` → rename), EOL/BOM/финальный `\n` и маркеры — через `Document::to_text`.
- `doc_get` поддерживает `offset`/`limit` (пагинация >5000), `session.loadMore` на фронте заготовлен.

**Фронтенд — UI собран поверх stores (Фаза 2 закрыта по коду):**
- `api/types.ts`, `api/ipc.ts` (объект `api.*`, класс `IpcError`), `api/events.ts`,
  `api/dialogs.ts` (обёртки `open`/`save` из `@tauri-apps/plugin-dialog`).
- `store/ui.ts` (тосты, confirm-диалог как Promise, modeSelect, поиск, focusRequest),
  `store/settings.ts`, `store/session.ts` (вся логика редактирования/поиска/маркеров/undo;
  добавлен `saveAs`).
- `actions.ts` — сценарии уровня приложения: `openFilesDialog`, `saveActiveAs`,
  `requestCloseTab` (Save/Discard/Cancel), `requestExit`/`confirmExit` (Save All/Exit/Cancel),
  `navigateRows` (legacy navigate_prev/next).
- `hooks/useHotkeys.ts` — Ctrl+O/S/Shift+S/W/Q/Up/Down, F2 (next marker), F3 (toggle marker),
  Ctrl+Z/Shift+Z. Маппинг F2/F3 — как в legacy (`rpyedit_gui.py:637–658`).
- `components/shell/*` (AppShell, ActivityBar, MenuBar, StatusBar, ToolsBar),
  `components/tabs/TabBar`, `components/panels/SearchPanel`,
  `components/table/ItemsTable` (TanStack Virtual, inline-edit по Enter/blur,
  Escape — отмена; колонка Original только в translate; строка Load-more при >5000),
  `components/dialogs/*` (Confirm, ModeSelect, InsertLine, Settings, Welcome, Exit),
  `components/common/*` (Modal, Toasts).
- Тесты: `api/ipc.test.ts` (snake_case-маппинги + IpcError), `store/ui.test.ts`,
  `store/session.test.ts`, `components/table/ItemsTable.test.tsx`, `App.test.tsx` (smoke).
  В `test/setup.ts` добавлен `cleanup()` (globals в vitest не включены).
- Typecheck / eslint / prettier / vitest (20 тестов) / vite build — зелёные.

**Реальные файлы (`test-rpy/`):**
- 27 .rpy из игр: `direct/` (direct-режим) и `tl/` (translate, BOM+CRLF).
- `src-tauri/tests/commands.rs::real_game_files_open_and_roundtrip`: открытие каждой
  копии → детект режима по папке → item_count > 0 → save без правок:
  `changed_lines == 0` и байт-в-байт идентичность. Все проходят (M2-критерий на
  реальном материале).

**Таблица — перенос текста (фикс «текст не помещается»):**
- Строки теперь динамической высоты: `virtualizer.measureElement` + `data-index`
  (стандартный паттерн TanStack Virtual для dynamic size), без фиксированного height.
- Editable-ячейка — авторастущая `textarea` (Enter — коммит, Shift+Enter — перенос;
  `\n` в тексте бэкенд экранирует при записи, запрещено только `\r`).
- Ячейки Tag/Original — `white-space: pre-wrap` + `overflow-wrap: anywhere`.

**Осталось по Фазе 2:**
- Визуальный прогон на реальных .rpy (`npm run tauri dev`): открыть → править →
  поиск/замена → маркеры → undo → сохранить (байт-в-байт без правок покрыт тестом).

---

## Заметки сессии (Фаза 3)

**Сделано (код-часть Фазы 3 закрыта, всё зелёное):**
- `crates/rpy-rpa`: `error.rs`, `pickle_subset.rs` (стековый pickle-интерпретатор:
  PROTO/MARK/EMPTY_DICT/SETITEMS/DICT/TUPLE1-3/BININT*/LONG1/LONG4/BINFLOAT/
  SHORT+BIN UNICODE/STRING/BYTES, memo BINPUT/BINGET, LIST/APPEND(S)/BUILD;
  прочее → `UnsupportedHeader`), `header.rs` (магия RPA-2.0/3.0/3.1/3.2/3.3,
  `%016x` offset + `%08x` key, XOR offset/length, prefix как есть), `extract.rs`
  (извлечение относительно папки архива, skip/force, маркер
  `<имя>.rpa.extracted_by_rpyedit` 1:1 с legacy, защита от path-traversal),
  `testutil.rs` (публичный генератор синтетических архивов — используется и в
  src-tauri-тестах). 17 тестов.
- `src-tauri`: `jobs.rs` (реестр JobId + CancellationToken, эмиссия job://*),
  `sidecar.rs` (резолв бинарника, запуск, таймаут 60 с, kill_on_drop, парсинг
  JSON-строк), `prepare.rs` (PrepReport; RPA последовательно через spawn_blocking,
  RPYC параллельно JoinSet + Semaphore min(cpus,4), суммарный таймаут 15 мин),
  `commands/project.rs` (project_open/project_prepare/project_tree), AppState.jobs,
  `From<RpaError> for AppError`. 24 lib-теста + 18 интеграционных (включая 5 новых
  на проект; фоновые job'ы реально исполняются под mock-рантаймом через глобальный
  tauri async runtime).
- Sidecar: `sidecar/unrpyc/rpyedit_unrpyc.py` (--json протокол, stdout только JSON,
  логи в stderr; проверен локально на Python 3.13: not-found, bad header),
  `unrpyc_lib` скопирован из legacy без изменений, `sidecar/build/rpyedit-unrpyc.spec`
  + `build.ps1` (ASCII-only!) + `build.sh`.
- Конфиг: `tauri.conf.json` → `bundle.externalBin: ["sidecar/rpyedit-unrpyc"]`;
  `src-tauri/build.rs` до `tauri_build::build()` создаёт текстовую заглушку
  `src-tauri/sidecar/rpyedit-unrpyc-<triple>(.exe)`, иначе tauri-build падает без
  бинарника (`copy_file` требует существования). `sidecar.rs` распознаёт заглушку
  по маркеру `rpyedit sidecar stub` и считает unrpyc недоступным. `src-tauri/sidecar/`
  в .gitignore.
- Фронтенд: типы `PrepReport/ProjectOpenOk/TreeEntry/Job*Payload`, `api.projectOpen/
  Prepare/Tree`, события `onJobProgress/onJobFinished`, `pickProjectFolder`,
  `store/project.ts` (дерево ленивое, job-прогресс, отчёт), `ProjectPanel`,
  `PrepareReportDialog`, ActivityBar/AppShell/MenuBar/App подключены, стили.
  Typecheck / eslint / prettier / vitest (25 тестов) — зелёные.
- CI: job `sidecar` (матрица win/ubuntu/macos, setup-python 3.12, build-скрипт,
  upload-artifact `sidecar-<os>`).

**Важные решения / подводные камни:**
- **Без новых крейтов, кроме tokio-util** (он уже был заявлен в workspace).
  tauri-plugin-shell не добавляли: sidecar запускается из Rust через tokio::process,
  поэтому capability на shell не нужна (это осознанное отклонение от ARCH §6.5 —
  безопаснее, webview процесса не видит).
- **Схема XOR (по unrpa/renpy)**: в RPA-3.0 ключ из заголовка применяется только к
  offset и length записи; prefix хранится как есть. Данные файла = prefix +
  байты архива `[offset..offset+length]`. Для 3.1/3.2/3.3 применена та же семантика —
  проверить на реальных архивах!
- **build.ps1 только ASCII**: Windows PowerShell 5.1 читает .ps1 без BOM как ANSI,
  кириллица в строках ломает парсер (TerminatorExpectedAtEndOfString).
- Резолв бинарника unrpyc: env `RPYEDIT_UNRPYC_BIN` (тесты/dev) → рядом с exe →
  `src-tauri/sidecar/` (по CARGO_MANIFEST_DIR) → target/{debug,release}. Переопределение
  по env проверяется на существование файла; несуществующий путь → «недоступен».
- `project_open` вызывается фронтом с `auto_prepare=false`, подтверждение отсутствия
  `game/` показывает фронт, затем фронт же запускает `project_prepare` по настройке
  `auto_prepare_project` (бэкенд-ветка auto_prepare в project_open осталась, но
  фронтом не используется).
- Детали ошибок в PrepReport ограничены 100 записями на бэкенде; фронт показывает ≤10.

**Дополнено (доводка Фазы 3):**
- **Сборка sidecar на win завершена**: в `build.ps1` исправлен детект Python —
  Store-заглушка `python`/`python3` (команда есть, интерпретатора нет) теперь
  отсеивается проверкой `--version`; stderr нативных команд не роняет скрипт под
  `$ErrorActionPreference="Stop"` (PS 5.1). PyInstaller 6.22 прогнан: бинарник
  `src-tauri/sidecar/rpyedit-unrpyc-x86_64-pc-windows-msvc.exe` собран и проверен.
- **Проверка бинарника end-to-end**: т.к. образцов .rpyc в репо нет, добавлен
  генератор `sidecar/build/make_sample_rpyc.py` — собирает валидный RENPY RPC2
  (zlib+pickle, fake-AST через `unrpyc_lib/decompiler/magic.py`: label start +
  narration + dialogue + return). Прогон: not-found/bad-header → JSON-error,
  `--json --clobber` → `{"status":"ok"}` + корректный `sample.rpy`, повтор без
  clobber → `{"status":"skipped"}`. Фикстура закоммичена:
  `src-tauri/tests/fixtures/sample.rpyc`; 2 автотеста декомпиляции реальным
  sidecar'ом (авто-скип без бинарника). Итого 25 lib + 19 интеграционных, зелёные.
- **CI sidecar-джоб** дополнен smoke-шагом (генерация .rpyc + декомпиляция
  собранным бинарником, grep по статусу/тексту). Фактический прогон GH Actions —
  при пуше (локально не воспроизвести).
- Убран неиспользуемый `toggleLeftPanel` из `store/ui.ts`; lint/typecheck/vitest
  (25)/prettier фронта зелёные.
- **Фикс обновления дерева проекта**: после `job://finished` подготовки
  перечитываются ВСЕ загруженные папки дерева (`refreshTree` в `store/project.ts`),
  а не только корень — новые .rpy появляются в папках архивов/рядом с .rpyc,
  т.е. на вложенных уровнях (+тест в `project.test.ts`).

**Осталось доделать по Фазе 3:**
1. **Прогнать CI-джоб sidecar** на сервере (ни разу не запускался; smoke-шаг
   добавлен, но факт прогона — только после пуша; возможны правки spec под
   linux/macos).
2. **Визуальный прогон GUI Фазы 3** (`npm run tauri dev`): ProjectPanel, прогресс,
   PrepareReportDialog, повторный Prepare c force (перезапись файлов).
3. Для RPA-3.2/3.3 реальных образцов нет: если prefix окажется XOR'нутым —
   расширить `header.rs` (сейчас применена семантика 3.0).
4. Мелочи: бенчмарк/proptest из Фазы 1 (P2) по-прежнему не сделаны.

**Тесты на реальном материале (закрыто):** в `test-rpy/testmod` лежит папка `game`
реального мода RoseBonds (Ren'Py 7): `scripts.rpa` (RPA-3.0, 55 записей),
`mod_assets.rpa` (RPA-3.0, 866 записей, 260 МБ) и 22 свободных `.rpyc`. По ним:
- найдена и исправлена ошибка pickle-подмножества (`BINUNICODE` — это opcode
  `'X'`/0x58 с u32-длиной, а не 0x8D; добавлены `UNICODE='V'`, `BINUNICODE8`,
  EMPTY_LIST/APPEND) — на синтетике она не проявлялась;
- индекс RPA-3.x — список сегментов `[(offset,length,prefix),...]`, `header.rs`
  принимает и список, и одиночный tuple; `extract.rs` конкатенирует сегменты;
- извлечение реальных архивов + золотое байт-сравнение 22 файлов со свободными
  копиями (`crates/rpy-rpa/tests/real_mod.rs`);
- полный пайплайн `project_prepare` на реальном моде и roundtrip 22
  декомпилированных `.rpy` через rpy-core (байт-в-байт) в src-tauri-тестах.

---

## Заметки сессии (фиксы фронтенда: Shift-выделение, undo/prompt для insert-delete)

**Баг 1 — Shift-выделение в таблице (`components/table/ItemsTable.tsx`):**
- Якорь диапазона брался из `selectedIds[0]` — после Ctrl-кликов диапазон строился от
  неверной строки, часть выделения терялась. Теперь якорь — отдельный `anchorRef`
  (последний клик без Shift; при Ctrl-клике переносится на кликнутую строку;
  одиночные программные выделения синхронизируются эффектом, сброс при смене документа).
- Ctrl+Shift-клик добавляет диапазон к текущему выделению (раньше не поддерживалось).
- Подавление нативного выделения текста: `onMouseDown` preventDefault при Shift
  + `window.getSelection().removeAllRanges()` в обработчике клика + `user-select: none`
  на `.table-row`.
- Тесты: 6 новых сценариев в `ItemsTable.test.tsx` (диапазон, якорь после Ctrl,
  повторный Shift, Ctrl+Shift, пустое выделение, mousedown).

**Баг 2 — undo/добавление-удаление строки в direct и подтверждение сохранения:**
- Фронтенд (`store/session.ts`): `insertLine`/`deleteLine` теперь локально помечают
  документ `modified=true`, `can_undo=true`, `can_redo=false` (мета дока + индикатор
  вкладки) — закрытие вкладки/выход снова предлагает Save/Discard/Cancel, пункт
  Edit → Undo доступен сразу, без ожидания `app://doc_meta`. `undo`/`redo` локально
  выставляют `can_redo`/`can_undo` после применения.
- Хоткеи (`hooks/useHotkeys.ts`): сопоставление по физической клавише `e.code`
  (с фолбэком на `e.key`) — Ctrl+Z/Ctrl+Shift+Z (и O/S/W/Q) работают в любой
  раскладке (в русской `e.key` для Z — «я», undo не срабатывал). +4 теста
  в `hooks/useHotkeys.test.tsx`.
- Корневая причина «не предлагает сохранить» после удаления — в rpy-core:
  `edit.rs::delete_line` делал только `refresh_modified()` (по флагам Item'ов),
  и удаление «чистой» строки не помечало документ изменённым (в отличие от
  `insert_line`). Добавлен `doc.modified = true`; в `src-tauri/src/undo.rs::redo`
  то же для redo(DeleteLine) — удалённая строка не представлена Item'ом.
  (cargo в этой среде недоступен — правки Rust верифицированы визуально,
  паттерн идентичен существующему в `insert_line`; прогнать `cargo test` при
  первой возможности.)
- Тесты: 3 новых в `store/session.test.ts` (insert/delete помечают modified+can_undo,
  undo после delete делает refetch и включает redo). Итого vitest: 39 тестов зелёные;
  typecheck / eslint / prettier / vite build — зелёные.

**Дополнение — пакетные операции для мультивыделения (Delete/Marker применялись к 1 строке):**
- Бэкенд: новые операции `undo.rs` `DeleteLines { deletes }` (восстановление в обратном
  порядке) и `SetMarkers { changes }`; redo `DeleteLines` форсирует `modified=true`.
  Новые команды `commands/doc.rs`: `doc_delete_lines` (дэдупликация id, валидация до
  изменений, одна undo-операция на пакет) и `doc_set_markers` (уникальные строки,
  меняются только отличающиеся). Регистрация в `lib.rs` + интеграционные тесты
  (2 новых в `tests/commands.rs`) + unit-тесты undo (2 новых).
- Фронтенд: `api/types.ts` + `api/ipc.ts` (`docDeleteLines`/`docSetMarkers`),
  `store/session.ts` — `deleteLines(itemIds)` и `toggleMarkers(itemIds)` (семантика:
  если хоть одна строка без маркера — ставим всем, иначе снимаем со всех; маркер
  ставится на строку целиком). ToolsBar/MenuBar/F3 переведены на пакетные действия;
  одиночный `toggleMarker` остался для кнопки маркера в строке таблицы.
- Тесты vitest: +4 (store batch delete/markers), +2 (ipc маппинг). Итого 43 зелёные;
  typecheck / eslint / prettier / vite build — зелёные. Rust-правки без cargo —
  прогнать `cargo test` при первой возможности.

---

## Заметки сессии (переименование продукта + линии версий 0.99 / 1.X)

**Решения:**
- Продукт переименован: `RpyEdit 2` → **rpyEdit** (строчная `r`, заглавная `E` —
  регистр фиксирован, «2» из имени убрано).
- Масштаб — display + идентификаторы: `tauri.conf.json` (productName, заголовок окна),
  `frontend/index.html`, WelcomeDialog/MenuBar, `package.json` (`rpyedit`,
  `rpyedit-frontend`), repository в корневом Cargo.toml (`SDV284/rpyedit`),
  описание пакета `rpy-app`, лог `rpyedit.log` (`lib.rs`), стартовое сообщение,
  temp-префиксы в тестах (`rpyedit-test-`, `rpyedit-prepare-`, `rpyedit-settings-`),
  keyring-сервис в плане — `rpyedit` (ARCH §6.6).
- **Не меняются (совместимость 1:1 с legacy)**: маркер `# rpyedit-breakpoint`,
  маркер `.extracted_by_rpyedit`, путь миграции `~/.rpyedit/settings.json`,
  sidecar-имена (`rpyedit-unrpyc`, `RPYEDIT_UNRPYC_BIN`, `rpyedit_unrpyc.py`,
  маркер стаба `rpyedit sidecar stub`), identifier `com.rpyedit.app`, имена крейтов
  (`rpy-core`/`rpy-rpa`/`rpy-ai`/`rpy-app`).
- **Линии версий**:
  - `0.99` — первый публичный релиз (тег `v0.99.0` вместо бывшего `v1.0.0-beta.1`):
    фазы 0–3 + минимальный ИИ/МТ — Google Translate (одиночный + batch) и AI refine
    на **всех трёх провайдерах** (Gemini, OpenAI-compat, Ollama), ключи в keyring.
  - `1.X` — «глубокий» перевод (новая Фаза 6): batch AI-перевод файла/проекта через
    LLM, глоссарии персонажей/терминов, память переводов/консистентность.
    TMX/PO и diff-view — будущий бэклог (PLAN.md §8).
- Следствия для Фазы 4: `openai_compat.rs`/`ollama.rs` повышены P1 → P0 (все
  провайдеры нужны к 0.99); `batch.rs`/`translate_batch` — только batch Google
  Translate; batch AI-перевод через LLM перенесён в Фазу 6.

**Репозиторий (создан в этой сессии):**
- `git init -b main`, initial commit `a3885eb` (252 файла). `.gitignore` дополнен
  `test-rpy/testmod/` (реальный мод ~260 МБ — в git не хранится, тесты авто-скипаются).
- Новый `.gitattributes`: `* text=auto eol=lf` (детерминированный LF, согласовано с
  `.editorconfig`) + `*.rpy -text` и бинарные маски — фикстуры байт-в-байт на всех ОС.
  Включённый `core.autocrlf` без этого портил бы checkout CRLF-фикстур на Windows.
- GitHub (gh CLI, аккаунт SDV284): старый Python-проект занимал `SDV284/rpyedit` →
  переименован в `SDV284/rpyedit-legacy` (`gh repo rename`, редирект со старого URL),
  затем создан новый приватный `SDV284/rpyedit`, запушен `main`.
- URL `repository` в корневом Cargo.toml — `https://github.com/SDV284/rpyedit`.
