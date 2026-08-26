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

---

## Заметки сессии (Фаза 4, этап 4.1 — бэкенд)

**Решение сессии:** Фаза 4 разбита на два этапа — **4.1 бэкенд** (rpy-ai + src-tauri)
и **4.2 фронтенд** (диалоги/панели поверх готовых команд). Этап 4.1 завершён;
4.2 начинается после зелёного `cargo test --workspace` (зафиксировано в TODO.md и PLAN.md §4/§5).

**Сделано (этап 4.1 закрыт, всё зелёное):**
- `crates/rpy-ai` (54 теста): `provider.rs` (trait'ы `AiProvider`/`TranslateProvider`
  — объектно-безопасные, boxed futures; `AiError` с классификацией: статус-коды
  первичны (401/403→Auth, 429→RateLimit, 404→ModelNotFound, 5xx→Network), затем
  ключевые слова legacy; `with_retries` ×3 с backoff `delay×(attempt+2)`, Auth/
  ModelNotFound без повторов), `sanitize.rs` (clean_response: code-fence/кавычки/
  пробелы — фикс мёртвой `startswith('')` legacy, урок №5; `validate_vars` — одна
  функция, урок №3), `prompt.rs` (дословный порт промптов legacy translate/direct +
  рендер контекста ±N: Original/Current Translation пары, Original Line для
  комментариев-оригиналов, Raw Line с обрезкой 75 симв.; в direct сырые строки без
  tag_prefix — паритет с legacy), `gemini.rs` (v1beta list models с пагинацией и
  фильтром generateContent/без embed, имена без префикса `models/`; generateContent
  с 4×BLOCK_NONE; пустой/заблокированный ответ → Blocked с причиной),
  `openai_compat.rs` (/v1/models + /v1/chat/completions, нормализация base_url:
  хвостовой `/v1` убирается), `ollama.rs` (/api/tags + /api/chat; connection refused
  → «Ollama is not reachable … (is it running?)»), `gtranslate.rs` (client=gtx,
  склейка сегментов `[0][i][0]`; статическая таблица 105 языков code/name_en/name_ru —
  урок №6), `batch.rs` (порт семантики `BatchTranslateWorker`: sequential с delay,
  удвоенная задержка после ошибки-исключения, cancel до/после запроса, warning по
  `[переменным]` против `vars_source` (оригинал в translate-режиме), отчёт
  processed/success/errors/warnings/made_changes/cancelled + details ≤100; один
  worker — урок №2), `netmon.rs` (TTL-кэш 30 с, инъектируемый checker для тестов).
- `src-tauri` (34 lib + 30 интеграционных): `keystore.rs` (trait `KeyStore`:
  `SystemKeyStore` — keyring v3 сервис `rpyedit`; `MemoryKeyStore` для тестов —
  CI-среды без secret service не роняют тесты; маска `...abcd`), `commands/ai.rs`
  (`ai_providers` configured-флаги: gemini/openai_compat по ключу, openai_compat
  дополнительно требует base_url, ollama всегда true; `ai_list_models` кэш 5 мин
  в AppState.model_cache; `ai_refine`: снапшот item'а и контекста под замком без
  удержания на время сети, контекст `build_context` — порт
  get_context_for_translate_item/get_context_for_direct_item, ответ через
  clean_response + warnings по validate_vars), `commands/translate.rs`
  (`translate_languages`, `translate_text`, `translate_batch` — job с точечными
  `job://item_updated`, правки через `apply_edit`, undo одной операцией Replace,
  `emit_doc_meta` после batch; `translate_batch_cancel`), `apikey_set/status/delete`
  в `commands/settings.rs` (invalidate кэша моделей при смене ключа; ollama без
  ключа), `jobs.rs` — payload/emit `job://item_updated`, `error.rs` —
  `From<AiError> for AppError`, `lib.rs` — AppState { keys, model_cache, netmon },
  фоновый netmon-монитор (emit `app://net_status` только при изменении).
- Тесты: 54 rpy-ai; +4 lib-теста rpy-app (build_context direct/translate/окно,
  effective langs); +7 интеграционных (translate_languages, apikey flow/валидация,
  ai_providers, ai_list_models E_AUTH/E_VALIDATION, ai_refine валидации,
  translate_batch валидации + идемпотентная отмена). `cargo test --workspace`,
  `cargo fmt --check`, `cargo clippy -- -D warnings` — зелёные.

**Важные решения / подводные камни:**
- **Keyring v3 требует platform-features**: в workspace `keyring` указан с
  `features = ["apple-native", "windows-native", "linux-native"]`, без них
  `Entry::new` падает `NoStorageAvailable`.
- **Тесты не зависят от OS keychain**: `AppState::with_key_store(config_dir,
  Box::new(MemoryKeyStore::new()))`; прод — `AppState::new` с `SystemKeyStore`.
  В mock-рантайме сетевые команды тестируются только на валидационных ветках
  (до сети); реальные прогонки провайдеров — вручную на этапе 4.2.
- **Мутимент с кодировками PowerShell 5.1**: `Add-Content`/`Set-Content` без
  `-Encoding UTF8` пишут ANSI и ломают кириллицу; при чтении UTF-8 без BOM как ANSI
  портится весь файл. Все правки .rs — только через edit/write-инструменты; после
  PowerShell-операций проверять байты (BOM `EF BB BF`, mojibake `Ð`/`â€`).
- **Rust-литералы с `\`-переносом съедают отступы** следующей строки —
  фикстуры с indentation (translate-блоки) писать одной строкой с `\n`.
- `ai_refine`/`translate_batch` сначала снимают снапшот под Mutex'ом, затем
  отпускают его на время сетевых запросов; `on_item` batch'а кратко берёт замок
  для `apply_edit` + эмиссии события.
- Языки в `ai_refine`: target = doc.target_lang (если `use_detected_target_lang`)
  → иначе settings.default_target_language; source = doc.source_lang → default.
- `translate_batch`: `vars_source` = оригинал (translate-режим) — переменные
  сверяются с оригиналом, а не со старым переводом (семантика legacy).
- Пустой `item_ids` в `translate_batch` — E_VALIDATION (фронт сам решает, что
  переводить: выделение или все строки).

**Осталось по этапу 4.1 (не блокирует 4.2):**
- P2 wiremock-тесты HTTP-слоя провайдеров.
- Ручные прогоны refine/GT с реальными ключами — вместе с UI этапа 4.2.

---

## Заметки сессии (Фаза 4, этап 4.2 — фронтенд)

**Сделано (этап 4.2 закрыт по коду, всё зелёное):**
- API-слой: `api/types.ts` — зеркала `ProviderInfo/ModelsOk/RefineOk/Language(code/name_en/
  name_ru)/TranslateTextOk/BatchOk/ApiKeyStatusOk/BatchReport/BatchDetail/
  JobItemUpdatedPayload/NetStatusPayload`; `api/ipc.ts` — обёртки `aiProviders/aiListModels/
  aiRefine/translateLanguages/translateText/translateBatch/translateBatchCancel/apiKeySet/
  apiKeyStatus/apiKeyDelete`; `api/events.ts` — `onJobItemUpdated`, `onNetStatus`.
- Сторы: `store/ai.ts` (языки из статической таблицы, провайдеры, модель с кэшем
  `models_cached`, netOnline из события, persist выборов в settings), `store/jobs.ts`
  (batch GT: confirm → job, прогресс, точечные обновления, отчёт, Cancel);
  `store/session.ts` — `applyItemText` (точечная правка text+modified для
  `job://item_updated`); `store/ui.ts` — `aiEditItemId/translateItemId/apiKeyOpen`.
- Диалоги: `ApiKeyDialog` (gemini/openai_compat, show/hide, маска `...abcd`, удаление
  с подтверждением; после изменений — refresh провайдеров/моделей), `AiEditDialog`
  (Original в translate, Instruction с default-портом legacy, Suggestion редактируемый,
  warnings от бэкенда), `TranslateDialog` (source/target из таблицы, перевод оригинала,
  Apply), `BatchProgressDialog` (прогресс-бар + Cancel при запуске, отчёт details ≤10
  после; во время прогона закрыть нельзя — только Cancel), `SettingsDialog` + секция AI
  (провайдер/модель/openai_base_url/ollama_url + кнопка API Keys…).
- Оболочка: `TopBar` (Target/Source — статическая таблица + «Auto» для source, Provider
  с меткой «(not configured)», Model с кэшем и кнопкой перезагрузки), `ToolsBar`/`MenuBar`
  — кнопки AI/GTranslate/Batch GTranslate с предусловиями и tooltip-причинами,
  `StatusBar` — сегменты AI-провайдера и Online/Offline, `AppShell` — TopBar между
  TabBar и ToolsBar; `Modal` — вариант `wide` (820px).
- Утилита `vars.ts` (extractVars/varsChanged) — клиентская проверка `[переменных]`
  перед Apply с confirm-диалогом (паритет legacy-кнопок Yes/No); бэкенд дополнительно
  возвращает warnings из `doc_edit_item`.
- Тесты: +28 (vars×3, ai-store×6, jobs-store×7, TranslateDialog×4, AiEditDialog×4,
  ipc-маппинги×4) — итого 71 vitest; typecheck / eslint / prettier / vite build зелёные.

**Важные решения / подводные камни:**
- **Источник языков для GT-операций — TopBar** (персистится в `default_source/target_language`,
  паритет legacy `handle_*_language_changed`). `ai_refine` языки берёт бэкенд сам
  (doc-детект → настройки), комбы для него — только подсказка.
- **Кнопки блокируются по «мягким» предусловиям**: сеть учитывается только при
  `netOnline === false` (null = ещё не знаем — не блокируем); AI требует configured-
  провайдер (ollama всегда true), GT/Batch — непустой target. Причина — в tooltip.
- **Batch-диалог открывается сразу при старте job'а** (`batchReportOpen=true`), progress
  и отчёт живут в одном компоненте; чужие job_id фильтруются по `batchJobId`
  (job://progress и job://finished слушают и project-store, и jobs-store — каждый
  фильтрует свой).
- `JobFinishedPayload.report` — union `PrepReport | BatchReport | null`; project-store
  кастит в PrepReport (свой job), jobs-store — в BatchReport.
- Пустая инструкция в AIEditDialog → default legacy («Improve the text…»), бэкенд
  пустую инструкцию отклоняет (E_VALIDATION).
- Suggestion/Translation в диалогах редактируемые (как legacy QTextEdit) — можно
  поправить ответ перед Apply.
- `ApiKeyDialog` не даёт управлять ключом ollama (бэкенд отклоняет: ключ не нужен).
- При смене провайдера в TopBar модель сбрасывается на `default_model` из настроек;
  если текущая модель не в списке — показывается отдельным пунктом.

**Осталось по этапу 4.2:**
- Ручные прогоны с реальными ключами (Gemini/OpenAI-compat refine, GT single,
  GT batch 20 строк + отмена) — `npm run tauri dev`.
- Визуальная проверка TopBar/диалогов (визуальный прогон GUI Фазы 2/3 ещё не закрыт).

---

## Заметки сессии (Фаза 4, фиксы: User-Agent, удаление Ollama, reasoning)

**Претензии пользователя и принятые решения:**

1. **Google Translate «rate limit / страница Sorry…» и Cloudflare-страницы на
   OpenAI-compat.** Причина: все HTTP-клиенты создавались `reqwest::Client::new()`
   и слали `User-Agent: reqwest/…`, который Google gtx и Cloudflare-защита
   блокируют. Решение — новый модуль `rpy-ai::http` с общим клиентом
   (`shared_client()`): браузерный User-Agent (Chrome) + `connect_timeout` 15 с;
   используется в gemini/openai_compat/gtranslate. Дополнительно в
   `provider::classify_http_error` и `gtranslate` добавлен детект HTML-страниц
   (`looks_like_html`): вместо куска разметки в тост попадает короткое сообщение
   «server returned an HTML … page — likely bot protection or rate limit», а
   успешный по статусу HTML-ответ gtx трактуется как `RateLimit`.

2. **Ollama удалён из scope 0.99** (нет возможности протестировать). Удалены
   `crates/rpy-ai/src/ollama.rs`, ветки `build_provider`/`ai_providers`,
   спец-случай в `apikey_*` и `keystore::PROVIDERS`, поле `ollama_url` в
   настройках, весь фронтенд (PROVIDERS, isConfigured, SettingsDialog,
   ApiKeyDialog). `PROVIDERS = ["gemini", "openai_compat"]`.

3. **Reasoning-режимы для CoT-моделей** («долго думают и выдают чушь»). Добавлен
   `rpy_ai::provider::Reasoning` (`Auto/Off/Low/Medium/High`, serde lowercase,
   `parse()` для строк с fallback на `Auto`):
   - **Gemini** → `generationConfig.thinkingConfig.thinkingBudget`:
     Off=0, Low=2048, Medium=8192, High=-1 (динамический), Auto → поле не шлётся.
   - **OpenAI-compat** → best-effort набор vendor-полей разом (пользователь
     использует несколько разных серверов): `reasoning_effort` (OpenAI/vLLM/LM Studio),
     `reasoning` (OpenRouter), `thinking` (DeepSeek), `enable_thinking` (Qwen3).
     Off шлёт только disable-поля без `reasoning_effort` (у OpenAI нет значения «off»).
     Auto не шлёт ничего. Непонятные серверу поля обычно игнорируются.
   - Промпт разнесён на **system** (роль + жёсткие правила: ONLY output, без
     пояснений/кавычек/маркдауна, теги `{…}` и переменные `[…]` не трогать) и
     **user** (данные: original/current/instruction/context). Gemini — `systemInstruction`,
     OpenAI-compat — первое сообщение `role: system`.

**Миграция настроек:** `schema_version` поднят 2 → 3; добавлено `default_reasoning`
(default `auto`), удалено `ollama_url`. Старые settings.json читаются: serde
игнорирует неизвестные поля, `default_reasoning` добирается из default;
`default_provider: "ollama"` на фронте нормализуется к `gemini`
(`normalizeProvider`/`normalizeReasoning` в `store/ai.ts`).

**UI:** селектор Reasoning в TopBar (рядом с моделью, persist в `default_reasoning`)
и в SettingsDialog; `ai_refine` принимает опциональный `reasoning` (пусто → настройка).

**Верификация:** `cargo test --workspace` (59 rpy-ai + 35 lib + 30 интеграционных
rpy-app), `cargo fmt`, `cargo clippy -- -D warnings`; фронтенд — typecheck/eslint/
prettier/vite build/vitest (71 тест) — всё зелёное. Ручные прогоны провайдеров с
реальными ключами и проверка reasoning — следующим шагом (см. TODO Фаза 4).

---

## Заметки сессии (диагностика: Google Translate 429 и void.ai 403)

Пользователь после фикса UA сообщил: OpenAI-compat (void.ai) → HTTP 403,
GTranslate → HTTP 429; в программе показывается только код ошибки. Решение
сессии: **пока только анализ, код не менять.**

**Google Translate 429 — это IP-блок Гугла, а не User-Agent.**
- Проверка со сборочной машины: `translate_a/single` (client=gtx) стабильно
  200 и с дефолтным, и с браузерным UA; 8 запросов подряд — все 200. Значит
  дело не в заголовках запроса.
- 429 + страница «Sorry…» = rate-limit/блокировка **IP пользователя** Гуглом.
  Наша новая ошибка теперь хотя бы честно это сообщает.
- Усугубляет: `translate_text` берёт `batch_delay_ms` (дефолт 100 мс) как базу
  backoff → повторы при 429 идут через ~200–300 мс, что для гугловского
  rate-limit слишком агрессивно.
- **Выбранное решение (НЕ реализовано):** уважать заголовок `Retry-After` и
  заметно увеличить паузы между повторами именно при rate-limit.

**void.ai (api.voidai.app) 403 — не Cloudflare и не «неверный ключ».**
- Эндпоинт за Cloudflare, но **не** блокирует: `GET /v1/models` = 200 с полным
  списком моделей даже без авторизации (`cf-cache-status: BYPASS`, JSON).
- `POST /v1/chat/completions` без ключа и с фейковым ключом = **500** с JSON
  `{"error":{"message":"An error occurred. Reference: req_…","type":"api_error",
  "code":"request_failed"}}` — а **не** 401/403. Значит 403 ≠ неверный ключ.
- Гипотезы причины 403 (по убыванию вероятности):
  1. **Модель недоступна по плану ключа**: в `/v1/models` у каждой модели есть
     `plan_requirements` (free/economy/basic/premium/…). ~~Выбор модели выше
     плана ключа → 403.~~ **Отклонено**: у пользователя платный план.
  2. **Модели нет у void.ai — ПОДТВЕРЖДЕНО**: пользователь refine'ил с моделью
     по умолчанию `gemini-2.0-flash`, которой **нет** в списке void.ai (там
     `gemini-2.5-flash`, `gemini-3.5-flash`, …). Если поле Model в TopBar пустое
     или после смены провайдера, `store/ai.ts::setProvider` ставит модель из
     `settings.default_model` = `gemini-2.0-flash` → запрос несуществующей модели → 403.
  3. Региональные/аккаунтные ограничения провайдера.
  4. (маловероятно) строгая валидация лишних reasoning-полей — они шлются только
     при `reasoning != auto`, по умолчанию `auto` не шлёт ничего.
- **«Показывается только код ошибки»**: при 403 тело ответа пустое или не в
  формате `{"error":{"message":…}}`, поэтому `classify_http_error` даёт пустую
  строку и тост показывает `[E_AUTH]` без текста. Стоит для пустых тел выводить
  «HTTP <код> (пустой ответ)».
- **Что нужно от пользователя, чтобы подтвердить причину:** какая модель была
  выбрана в TopBar; работает ли curl-пример провайдера с его реальным ключом;
  какой план у ключа (список `plan_requirements` модели).
  **Ответ пользователя:** план платный (гипотеза 1 отклонена), curl не проверял,
  модель была дефолтная `gemini-2.0-flash` → **гипотеза 2 подтверждена**.

**Согласованные фиксы (ОТЛОЖЕНЫ — решение сессии: пока только заметки):**
1. **Provider-aware выбор модели**: в `store/ai.ts::setProvider` после загрузки
   списка моделей провайдера, если `settings.default_model` в нём отсутствует, —
   авто-выбрать первую доступную и сохранить как `default_model` (иначе при
   старте `init` снова поставит несуществующую у провайдера модель). Учесть, что
   при пустой модели бэкенд `build_provider` тоже берёт `settings.default_model`,
   т.е. фронт обязан подставлять именно валидную модель.
2. **Понятная ошибка при пустом теле**: в `classify_http_error` для пустого/
   не-JSON тела выводить «HTTP <код> (пустой ответ)», чтобы тост не показывал
   только код `[E_AUTH]`.

**Итог сессии:** только диагностика и заметки; GT-backoff/Retry-After и оба фикса
void.ai 403 — отложены до команды пользователя.

---

## Заметки сессии (Фаза 4: реализация отложенных фиксов GT 429 / void.ai 403)

Все три отложенных фикса из диагностики выше реализованы.

**1. Rate-limit backoff + `Retry-After` (`crates/rpy-ai/src/provider.rs`):**
- `AiError::RateLimit(String, Option<Duration>)` — второе поле — пауза из
  заголовка `Retry-After` ( accessor `AiError::retry_after()`); маппинг в
  `AppError::RateLimit` игнорирует поле (в IPC уходит только сообщение).
- `parse_retry_after`/`retry_after_headers` — парсинг заголовка (секунды;
  HTTP-date-вариант не нужен — Google/Cloudflare шлют секунды). Новая
  `classify_response_error(status, headers, body)` — как `classify_http_error`,
  но переносит `Retry-After` в ошибку; все HTTP-обработчики (gemini,
  openai_compat, gtranslate) переведены на неё (заголовки снимаются до
  `resp.text()`). HTML-блок gtx тоже несёт `Retry-After`, если был.
- `with_retries`: пауза при rate-limit — `max(Retry-After, delay×(attempt+2)×10)`,
  потолок 60 с (`RATE_LIMIT_FACTOR=10`, `MAX_BACKOFF`); прочие ошибки — по-прежнему
  `delay×(attempt+2)`. Для GT (база `batch_delay_ms`=100 мс) повторы при 429 теперь
  через ~2–3 с вместо 200–300 мс; Auth/ModelNotFound — без повторов, как было.

**2. Понятная ошибка при пустом теле (`classify_http_error`):**
- пустое/whitespace тело → сообщение `HTTP <код> (empty response)` (без статуса —
  `empty response`), тост больше не показывает голый код `[E_AUTH]` при 403 с
  пустым ответом. Не-JSON, но непустые тела по-прежнему показываются как есть.

**3. Provider-aware выбор модели (`frontend/src/store/ai.ts`):**
- Новое действие `ensureValidModel`: если список моделей провайдера загружен и
  сохранённая `settings.default_model` в нём отсутствует — выбирается первая
  доступная и сохраняется в `default_model` (иначе `init` на старте снова поставит
  несуществующую → 403, кейс void.ai + `gemini-2.0-flash`). Список недоступен
  (нет ключа/сети) — сохранённая модель не затирается.
- Вызывается из `loadModels` (успех и ошибка) и из кэш-ветки `setProvider`;
  `setProvider` больше не ставит модель из настроек напрямую. Персист только при
  фактической замене модели.

**Верификация:** `cargo test --workspace` (rpy-ai 65 — +6 новых на Retry-After/
пустое тело/backoff; rpy-app 35 lib + 30 интеграционных; без регрессий),
`cargo fmt --check`, `cargo clippy -- -D warnings`; фронтенд — typecheck/eslint/
prettier/vite build/vitest 76 (+5: init/setProvider provider-aware выбор модели).
Ручные прогоны с реальными ключами (TODO Фаза 4) по-прежнему не выполнены.

**Дополнение той же сессии (ошибки не пропали — повторная диагностика):**

Пользователь: 429/403 воспроизводятся. Проверка на живой системе (settings.json,
keyring, зонды реальным ключом) дала две независимые причины:

1. **OpenAI-compat 403 — Cloudflare-защита сервера от «браузерного» UA.**
   Зонд `api.voidai.app/v1/models` реальным ключом из keyring: 403 + HTML
   «Just a moment…» (JS-challenge Cloudflare) на ЛЮБОЙ запрос через
   `shared_client` (браузерный Chrome UA) — даже без авторизации; при этом
   запросы с UA `curl/…`, `WindowsPowerShell/…` и `rpyEdit/0.99` проходят (200).
   Т.е. Cloudflare сервера считает «браузер без JS» headless-ботом — фикс UA из
   прошлой сессии для OpenAI-compat обернулся вредом (для Google gtx браузерный
   UA по-прежнему нужен). В настройках пользователя к тому же
   `default_model` = локальный GGUF-путь (от LM Studio), отсутствующий у void.ai,
   — из-за 403 список моделей не грузился, и `ensureValidModel` не мог его
   заменить.
   **Фикс:** `rpy-ai::http::api_client()` — отдельный общий клиент с нейтральным
   `API_USER_AGENT = "rpyEdit/0.99"`; `OpenAiCompatProvider` переведён на него,
   gemini/gtranslate остались на браузерном `shared_client()`. Проверено зондом
   через реальный `OpenAiCompatProvider` с ключом из keyring: `list_models` →
   83 модели, `refine` (gpt-4o-mini) → 200 «Привет, мир». После этого
   `ensureValidModel` на старте заменит GGUF-модель на доступную у провайдера.
2. **GTranslate 429 — IP-блок Гугла этой машины, не UA.** 429 на любой запрос
   `translate_a/single` с любым UA (curl/PowerShell/браузерный/rpyEdit) даже
   вне приложения. Кодом не лечится: ждать снятия блока (часы–дни) или сменить
   сеть/VPN. Реализованный ранее backoff ×10 + Retry-After снижает риск
   повторного блока и шансы повторов после частичного снятия.

Итог: 403 закрыт фиксом UA (rpy-ai 66 тестов, fmt/clippy чистые); 429 — внешняя
блокировка IP, подтверждена диагностикой.

**Дополнение 2 (нет ответа на refine без ошибок — зависшие запросы):**

Симптом: провайдер подключён (список моделей грузится, `default_model` авто-
заменён на `gpt-4o-mini`), но на «Send Request» ответ не приходит, ошибок нет.
Зонды реальным ключом: одинаковые запросы к void.ai (gpt-4o-mini, reasoning
auto/off, любые инструкции) то отвечаются за ~1 с, то виснут >60 с — в двух
прогонах картина зеркальная (Auto вис, Off работал; потом наоборот). Вывод:
нестабильность/очередь на стороне сервера-агрегатора, от формы запроса не
зависит.
**Корневая причина «тишины»:** у HTTP-клиентов не было таймаута запроса
(только `connect_timeout` 15 с) — зависший запрос держал диалог бесконечно,
`with_retries` не включался (запрос не завершался ошибкой).
**Фикс:** `http::REQUEST_TIMEOUT = 120 с` (`.timeout()` на `shared_client` и
`api_client`); `classify_transport_error`/`classify_body_error` дополнительно
проверяют `err.is_timeout()` → `Network` (строка ошибки reqwest не всегда
содержит ключевые слова — «чёрный» тест на висящий сервер это ловит). Теперь
зависший запрос завершается `E_NETWORK` и повторяется через `with_retries`
(повторы осмысленны: зонд показал, что запрос сразу после зависшего
отвечается сразу). Худший кейс до ошибки — 3×120 с + задержки; отмена
запроса из диалога — кандидат в бэклог.
rpy-ai 67 тестов, fmt/clippy чистые; временный зонд удалён.

**Финальные ручные прогоны:** refine работает на обоих провайдерах — Gemini
и OpenAI-compat (void.ai). GTranslate single/batch заработал через VPN —
подтверждено, что 429 был чисто IP-блоком Гугла (внешняя причина), код GT
(single/batch, backoff/Retry-After) исправлен. Фаза 4 закрыта полностью
(см. TODO.md Milestone M4).

---

## Заметки сессии (Фаза 5 — полировка и релиз 0.99)

**Сделано (код Фазы 5 закрыт, всё зелёное):**

- **i18n (P0):** `i18next@25` + `react-i18next@16` (v26 сломана для нас: убран
  `initImmediate`, init асинхронный — откатились на стабильную пару). Словари
  `frontend/src/i18n/{en,ru}.json` (~190 ключей), `i18n/index.ts` — init с
  `initImmediate: false` (синхронно до первого рендера), `applyUiLanguage()`:
  `system` → `navigator.language` начинается с `ru` → ru, иначе en. В компонентах —
  `useTranslation()`, в сторах/`actions.ts`/`api/dialogs.ts` — `i18n.t()` (синглтон).
  `PROVIDERS`/`REASONING_MODES` без label: переводятся в рендере через
  `providerLabel()`/`reasoningLabel()` (reactive при смене языка). Имена языков GT —
  `langLabel(l, lng)` выбирает `name_ru`/`name_en` по языку интерфейса (TopBar,
  TranslateDialog). Тесты: `test/setup.ts` импортирует `../i18n` → все 76 vitest
  прошли без изменений ассертов (en-словарь повторяет прежние английские строки;
  в en добавлен `modelSuffix` вместо хвоста в `itemIndex`).
- **Темы (P0):** `theme.ts::applyTheme()` ставит `document.documentElement.dataset.theme`
  (`dark`/`light`), для `system` — `matchMedia("(prefers-color-scheme: light)")`
  + слушатель смены схемы. CSS: тёмная палитра (legacy dark) на `:root,
  [data-theme="dark"]`, светлая переопределяет только переменные на
  `[data-theme="light"]`. Применение: `store/settings.ts::load()` (после
  `settings_get`) и `SettingsDialog::save()`. Селекторы темы и языка интерфейса —
  секция «Внешний вид» в настройках.
- **Updater (P0):** `tauri-plugin-updater@2.10` (API без `init()` — плагин строится
  `Builder::new().build()`), `tauri-plugin-process` (relaunch), `tauri-plugin-opener`
  (ссылки в About). Конфиг `plugins.updater`: endpoint
  `https://github.com/SDV284/rpyedit/releases/latest/download/latest.json`,
  pubkey сгенерирован `tauri signer generate` (приватный ключ:
  `%TEMP%\opencode\rpyedit-updater.key`, **перенести в секреты репо**
  `UPDATER_PRIVATE_KEY(_PASSWORD)` перед тегом; потеря ключа = смерть обновлений).
  Фронт: `updates.ts` — тихая проверка при старте по `check_updates_on_start`
  (ошибки только в console.warn), интерактивная — «Справка → Проверить обновления…»,
  установка через `downloadAndInstall()` + `relaunch()`; guard `isTauri()`
  (в тестах/браузере не дёргается). Capability: `updater:default`,
  `process:allow-restart`, `opener:default`.
- **Настройки — схема v4:** поля `check_updates_on_start: bool` (default true) и
  `crash_reports: bool` (default false); старые файлы v2/v3 читаются (serde default).
  Секция «Обновления и диагностика» в SettingsDialog.
- **Crash-лог (P2):** `lib.rs::install_crash_hook()` при `crash_reports` —
  `std::panic::set_hook` пишет `crash-<unix-ts>.log` (сообщение +
  `Backtrace::force_capture`) в app log dir; работает и с `panic = "abort"`.
- **Бандлы (P0):** версия поднята до **0.99.0** (workspace Cargo.toml,
  tauri.conf.json, package.json). `tauri.conf.json`: publisher/homepage/licenseFile/
  category/short+longDescription; NSIS `installMode: both`, языки English+Russian
  с селектором. Новый `.github/workflows/release.yml` (пуш тега `v*`): матрица
  windows-latest/ubuntu-22.04/macos-latest, sidecar перед сборкой, linux-зависимости
  (webkit2gtk + libfuse2 для AppImage), `tauri-apps/tauri-action@v0` — черновик
  релиза с заметками и артефактами; подпись updater из секретов (без них — бандлы
  без подписи).
- **About-диалог (P1):** новая команда `app_about` (`commands/app.rs`: name/version
  из `package_info`, log/config dir, `unrpyc_available`); фронт — `AboutDialog`
  (Справка → О программе; прежний confirm-заглушка из MenuBar убран), репозиторий
  открывается через plugin-opener. +2 интеграционных теста (app_about, schema v4).
  Итого rpy-app: 36 lib + 31 интеграционный.
- **Документация (P1):** README переписан (установка/использование/хоткеи),
  новый CONTRIBUTING.md (процесс, проверки, релиз/секреты updater).
  Скриншоты — вместе с GUI-прогоном.

**Решения сессии:**
- **e2e исключён из Фазы 5** (ответ пользователя: «не нужно вообще»). Playwright
  нативно не управляет Tauri-окном; WebDriver-мост (tauri-driver) — не Playwright
  и хрупок; mock-бэкенд не проверяет парсер. Покрытие: vitest 76 + интеграционные
  тесты Rust 31 + roundtrip на реальном моде. Зафиксировано в TODO/PLAN/ARCH.
- **Тег v0.99.0 — не сейчас:** только коммит Фазы 5; тег/публикация — после
  визуального GUI-прогона (заметка в TODO Фазы 5).

**Осталось до релиза 0.99:**
1. Визуальный прогон GUI (накопился за Фазы 2–5): i18n ru/en, темы, TopBar/диалоги,
   ProjectPanel, batch; регрессия на 2–3 реальных проектах Ren'Py.
2. Перенести приватный ключ updater в секреты GitHub (`UPDATER_PRIVATE_KEY`,
   `UPDATER_PRIVATE_KEY_PASSWORD`); ключ без пароля — можно перегенерировать с паролем.
3. Прогон CI (release.yml ни разу не запускался; возможны правки под Linux/macOS).
4. Тег `v0.99.0` → черновик релиза → публикация.
5. Мелочи из прежних фаз: бенчмарк/proptest (P2), образцы RPA-3.2/3.3.

**Верификация сессии:** `cargo test --workspace` зелёный (rpy-app 36 lib + 31 инт.,
rpy-ai 67, rpy-core, rpy-rpa), `cargo fmt --check`, `cargo clippy -- -D warnings`;
фронт — typecheck/eslint/prettier/vite build/vitest 76 — зелёные.

---

## Заметки сессии (лицензия, чистка репо, первый прогон CI/Release)

**Лицензия в About и закрытый репозиторий:**
- Репозиторий сначала остался приватным (MIT этого не требует — лицензия приложена
  к бандлам через `licenseFile` и показана в программе), но к концу сессии **открыт**
  (см. «Открытие репозитория» ниже). Ссылка на репозиторий из AboutDialog убрана
  (теперь репо публичный — при желании ссылку можно вернуть).
- AboutDialog переведён на вкладки «О программе» / «Лицензия»; полный текст MIT
  встроен константой в компонент (не переводится).
- Из SettingsDialog убраны поля «язык по умолчанию»: TopBar редактирует те же
  поля настроек дропдаунами и сразу персистит (`store/ai.ts`), а свободный ввод
  без валидации мог сломать запросы. Сами `default_source/target_language` в схеме
  остались — бэкенд берёт их как fallback (`commands/ai.rs`, `commands/doc.rs`).

**Чистка репозитория от реальных .rpy:**
- `test-rpy/` (29 файлов из игр/модов — чужой контент) убран из git: `git rm --cached`,
  `test-rpy/` целиком в .gitignore, файлы остались на диске как локальные фикстуры.
  Тест `real_game_files_open_and_roundtrip` авто-скипается без фикстур (паттерн
  testmod-тестов). README/CONTRIBUTING обновлены. Из истории git файлы вырезаны
  при открытии репозитория (см. ниже).

**Первый реальный прогон CI — фикс mock-рантайма на Linux/macOS:**
- CI-матрица до этого ни разу не проходила: ubuntu/macos валили все 28 интеграционных
  тестов `"<команда> not allowed. Plugin not found"`, windows проходил.
- Корень: в `tests/commands.rs` IPC-запрос слался с `url: "http://tauri.localhost"`.
  Tauri считает origin локальным по `tauri_protocol_url`: на Windows/Android это
  `http://tauri.localhost`, на остальных ОС — `tauri://localhost` (см.
  `tauri::manager::tauri_protocol_url` и `is_local_url`). На unix запрос попадал
  в ветку «remote origin» → ACL-проверка с пустым `Resolved::default()` из
  `mock_context` → отказ. Фикс: константа `LOCAL_URL` под платформой.

**Первый прогон release.yml — три фикса:**
1. **`frontendDist`**: `./frontend/dist` резолвится от папки `tauri.conf.json`
   (`src-tauri/frontend/dist` — не существует) → «Unable to find your web assets».
   Исправлено на `../frontend/dist`. Dev-режим не страдал (использует `devUrl`),
   прод-сборка запускалась впервые.
2. **`bundle.createUpdaterArtifacts: true`**: tauri-cli ≥ 2.9 не создаёт updater-
   артефакты (`.sig`/zip'ы) без этого флага — только секрета `TAURI_SIGNING_PRIVATE_KEY`
   уже недостаточно. tauri-action видит отсутствие `.sig` и пишет «Signature not
   found for the updater JSON. Skipping upload...» (без latest.json). Значение
   `true` = v2-формат (unzipped: `.exe.sig`, `.AppImage.sig` и т.д.); tauri-action
   понимает его через `unzippedSigs` (читает этот же флаг из конфига).
3. **Секреты**: `UPDATER_PRIVATE_KEY` добавлен в репозиторий из
   `%TEMP%\opencode\rpyedit-updater.key` (ключ без пароля; `UPDATER_PRIVATE_KEY_PASSWORD`
   не создавался — несуществующий секрет резолвится в пустую строку, что и нужно).

**Итог сборки v0.99.0 (черновик):** NSIS `.exe` + MSI (win x64), `.deb`/`.rpm`/
AppImage (linux amd64), `.dmg` + `.app.tar.gz` (macOS **только aarch64** —
macos-latest раннер arm64; Intel-маков нет в матрице), все с `.sig`, `latest.json`
с платформами `windows-x86_64[-msi|-nsis]`, `linux-x86_64[-appimage|-deb|-rpm]`,
`darwin-aarch64[-app]`; URL вида `releases/download/v0.99.0/...` (заработают после
публикации — до неё updater-эндпоинт 404, это норма для черновика).
CI на main зелёный (все 3 ОС).

**Замечания на будущее:**
- `windows-x86_64` в latest.json указывает на **MSI** (приоритет tauri-action по
  умолчанию; NSIS-вариант есть как `windows-x86_64-nsis`). Если захочется обновлять
  через NSIS — вход `updaterJsonPreferNsis: true` у tauri-action.
- macOS x86_64 не собирается; при необходимости добавить в матрицу `macos-13`.
- Предупреждение CI: identifier `com.rpyedit.app` заканчивается на `.app` —
  косметика для macOS; не меняем (совместимость 1:1 с legacy, PLAN.md).
- Тег v0.99.0 пересоздавался (force-push) по мере фиксов сборки; после публикации
  релиза тег не двигать.

**Открытие репозитория (решение этой же сессии):**
- Причина: с приватным репо **автообновления не работают** — релизы и ассеты для
  анонимов 404, `tauri-plugin-updater` шлёт GET без авторизации (`latest.json` и
  бандлы недоступны); скачивание установщиков из README тоже невозможно.
- Аудит истории: кроме `test-rpy/` чувствительного нет (ключи никогда не
  коммитились; единственный секрет — updater-ключ — в GitHub Secrets; в `legacy/`
  чужих .rpy нет).
- `git filter-repo --path test-rpy/ --invert-paths --force` — переписаны все
  коммиты и тег (новые хэши); проверка `git rev-list --all --objects` — следов
  `test-rpy` нет; отслеживаются только 12 синтетических фикстур. filter-repo
  удаляет remote `origin` — восстановлен вручную.
- Force-push `main` и `v0.99.0`; затем `gh repo edit --visibility public`.
- Force-push тега **автоматически перезапустил release.yml**: бандлы пересобраны
  на переписанном теге и заменили ассеты черновика (14 ассетов, свежий
  `latest.json`, подписи тем же ключом). CI на новой main зелёный (все 3 ОС).
- Пересоздавать бандлы вручную было не обязательно (релиз привязан к имени тега,
  дерево кода не менялось), но перезапуск случился сам и снял вопросы к provenance.
- Ветка на GitHub со старой историей не сохранялась; до force-push страховкой
  служил сам GitHub (старая история), после — только локальный `.git/filter-repo/`.

**Релиз опубликован** (`gh release edit v0.99.0 --draft=false`): скачивание
бандлов и updater-эндпоинт `releases/latest/download/latest.json` проверены
анонимно. Вернуть ссылку на репо в AboutDialog — позже (запись в TODO.md).

**Осталось:** визуальный GUI-прогон (регрессия на реальных проектах) — ручная
проверка установленного приложения.
