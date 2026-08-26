# ARCH.md — Архитектура rpyEdit

## 1. Общая схема

```
┌─────────────────────────────────────────────────────────────────────┐
│  Frontend (React + TS, webview)                                     │
│  ┌─────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────┐  │
│  │ AppShell/   │ │ ItemsTable   │ │ Panels:      │ │ Dialogs:    │  │
│  │ Tabs/Status │ │ (virtualized)│ │ Project/     │ │ AI, Transl, │  │
│  │             │ │              │ │ Search       │ │ Settings... │  │
│  └──────┬──────┘ └──────┬───────┘ └──────┬───────┘ └──────┬──────┘  │
│         └───────────────┴────────┬───────┴────────────────┘         │
│                         api/ (invoke + listen, типизировано)        │
└─────────────────────────────────┬───────────────────────────────────┘
                              IPC │ Tauri v2 (commands / events)
┌─────────────────────────────────┴───────────────────────────────────┐
│  src-tauri (crate rpy-app)                                          │
│  commands/ ── session.rs (DocId -> Document) ── undo.rs             │
│      │              │                                               │
│      │        settings.rs (JSON config dir + keyring)               │
│      │                                                              │
│      ├── tasks.rs (tokio jobs, cancel, emit progress)               │
│      └── sidecar.rs ──────────────────────► unrpyc sidecar (PyInstaller)
│                                                                     │
│  Зависимости workspace-крейтов:                                     │
│   rpy-core (парсер/модель/поиск)   rpy-rpa (RPA2/3)   rpy-ai (LLM)  │
└─────────────────────────────────────────────────────────────────────┘
```

Принципы:
- **Rust — единственный владелец состояния документов.** Фронтенд получает снапшоты
  и шлёт команды; никаких индексов вкладок как идентификаторов (урок legacy №13).
- **UI никогда не блокируется**: парсинг, сеть, sidecar — async-задачи;
  длительные операции возвращают `job_id` и шлют события.
- **Lossless-редактирование**: правка заменяет только span текста в исходной строке;
  строки без правок сохраняются байт-в-байт.

---

## 2. Структура репозитория

```
rpyedit/
├─ Cargo.toml                 # [workspace] members: crates/*, src-tauri
├─ rust-toolchain.toml        # stable
├─ crates/
│  ├─ rpy-core/
│  │  ├─ src/
│  │  │  ├─ lib.rs
│  │  │  ├─ lexer.rs          # сканирование строк: escapes, строки, комментарии
│  │  │  ├─ parser.rs         # контекстный парсер -> Vec<Item>
│  │  │  ├─ model.rs          # Document, Item, ItemKind, Mode, Span
│  │  │  ├─ mode.rs           # detect_mode
│  │  │  ├─ marker.rs         # # rpyedit-breakpoint
│  │  │  ├─ reconstruct.rs    # escape/unescape, замена span, сборка строки
│  │  │  ├─ search.rs         # find/replace (literal|regex)
│  │  │  ├─ edit.rs           # insert_line/delete_line, пересчёт индексов
│  │  │  └─ error.rs
│  │  └─ tests/
│  │     ├─ roundtrip.rs
│  │     ├─ kinds.rs
│  │     └─ fixtures/*.rpy
│  ├─ rpy-rpa/
│  │  ├─ src/ (lib.rs, header.rs, pickle_subset.rs, extract.rs)
│  │  └─ tests/ (+ генератор синтетических .rpa)
 │  └─ rpy-ai/
 │     ├─ src/
 │     │  ├─ lib.rs
 │     │  ├─ provider.rs       # trait'ы + классификация ошибок + Reasoning
 │     │  ├─ http.rs           # общий HTTP-клиент (браузерный User-Agent)
 │     │  ├─ gemini.rs         # REST v1beta
 │     │  ├─ openai_compat.rs  # любой /v1/chat/completions-совместимый API
 │     │  ├─ gtranslate.rs     # client=gtx REST + статическая таблица языков
 │     │  ├─ prompt.rs         # сборка промптов (translate/direct, system/user)
 │     │  ├─ batch.rs          # job-движок перевода
 │     │  ├─ sanitize.rs       # очистка ответа модели, validate_vars
 │     │  └─ netmon.rs         # кэш статуса сети (TTL)
 │     └─ tests/
├─ src-tauri/
│  ├─ Cargo.toml
│  ├─ tauri.conf.json
│  ├─ capabilities/default.json
│  ├─ icons/
│  └─ src/
│     ├─ main.rs / lib.rs
│     ├─ error.rs             # AppError -> serde-совместимый { code, message }
│     ├─ session.rs
│     ├─ undo.rs
│     ├─ settings.rs
│     ├─ jobs.rs              # реестр job_id -> CancellationToken
│     ├─ sidecar.rs
│     └─ commands/
│        ├─ mod.rs
│        ├─ doc.rs, session.rs, project.rs,
│        ├─ ai.rs, translate.rs, settings.rs
├─ sidecar/
│  ├─ unrpyc/                 # обёртка-раннер (Python), выдаёт JSON-строки в stdout
│  │  ├─ rpyedit_unrpyc.py    # argparse: --json, пути; печатает {"file","status","error"}
│  │  └─ unrpyc_lib/          # копия unrpyc v2.0.2 из legacy/utils/unrpyc_lib
│  └─ build/                  # PyInstaller .spec, скрипты сборки
└─ frontend/
   ├─ package.json, vite.config.ts, tsconfig.json
   ├─ index.html
   └─ src/
       ├─ main.tsx, App.tsx
       ├─ actions.ts            # сценарии уровня приложения (меню/хоткеи)
       ├─ i18n/                 # i18next: index.ts, ru.json, en.json
       ├─ theme.ts              # dark/light/system (CSS variables, data-theme)
       ├─ updates.ts            # Tauri updater: проверка/установка обновлений
       ├─ api/                 # ipc.ts, types.ts (зеркало IPC-типов Rust), events.ts
      ├─ store/               # session.ts, settings.ts, ui.ts, jobs.ts (zustand)
      ├─ components/
      │  ├─ shell/            # AppShell, ActivityBar, StatusBar, MenuBar
      │  ├─ tabs/             # TabBar, Tab
      │  ├─ table/            # ItemsTable, Row, EditableCell
      │  ├─ panels/           # ProjectPanel, SearchPanel
      │  ├─ dialogs/          # AiEditDialog, TranslateDialog, BatchProgressDialog,
      │  │                    # SettingsDialog, ApiKeyDialog, ModeSelectDialog,
      │  │                    # InsertLineDialog, ConfirmDialog, PrepareReportDialog
      │  └─ common/           # Button, Select, Modal, Spinner...
      ├─ i18n/                # ru.json, en.json
      └─ styles/              # variables.css, themes (dark/light), компоненты
```

---

## 3. rpy-core — модель и парсер

### 3.1. Основные типы (`model.rs`)

```rust
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mode { Direct, Translate }

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
pub enum ItemKind {
    Dialogue,             // char [attrs] "text"
    Narration,            // "text"
    Choice,               // "text":  (в menu)
    ScreenButton,         // button/textbutton "text" | _("text")
    ScreenLabel,          // label "text" (внутри screen!)
    ScreenTextStatement,  // text "text"
    ScreenTextProperty,   // tooltip/alt/title/placeholder/text "text"
    Variable,             // $ var = "..." | define/default var = "..."
    TranslateNew,         // new "..." (в translate X strings)
}

#[derive(Clone, Copy, Serialize)]
pub struct Span {
    pub line: usize,       // индекс строки в Document.lines
    pub start: usize,      // байтовый offset начала текста (без кавычек)
    pub end: usize,        // байтовый offset после закрывающей кавычки
    pub quoted: bool,      // true: "..." | false: _("...") — влияет на реконструкцию
}

#[derive(Clone, Serialize)]
pub struct ContextInfo {
    pub label: Option<String>,           // имя label
    pub screen: Option<String>,          // имя screen
    pub translate_lang: Option<String>,  // язык translate-блока
    pub translate_id: Option<String>,    // идентификатор translate-блока
}

#[derive(Clone, Serialize)]
pub struct Item {
    pub id: ItemId,                      // стабильный u64 в пределах документа
    pub kind: ItemKind,
    pub line_idx: usize,                 // строка редактируемого текста
    pub text: String,                    // текущий текст (unescape-нный)
    pub initial_text: String,            // текст на момент загрузки/последнего save
    pub span: Span,
    pub char_tag: Option<String>,        // для Dialogue
    pub variable_name: Option<String>,   // для Variable
    pub var_keyword: Option<VarKeyword>, // Dollar | Define | Default
    pub context: ContextInfo,
    pub original: Option<OriginalRef>,   // только для Mode::Translate
    pub has_marker: bool,
    pub modified: bool,                  // изменён в текущей сессии
}

#[derive(Clone, Serialize)]
pub struct OriginalRef {                 // пара «оригинал -> перевод»
    pub line_idx: usize,                 // строка оригинала (комментарий или old)
    pub text: String,                    // текст оригинала
    pub via: OriginalVia,                // Comment | OldString
}
```

`Document`:

```rust
pub struct Document {
    pub id: DocId,
    pub path: PathBuf,
    pub output_path: PathBuf,            // Save As меняет её
    pub mode: Mode,
    pub lines: Vec<String>,              // без маркеров и без EOL
    pub eol: Eol,                        // Lf | Crlf (детект при загрузке)
    pub has_bom: bool,
    pub items: Vec<Item>,
    pub markers: BTreeSet<usize>,        // индексы строк (file lines)
    pub detected_lang: Option<String>,   // из translate-блоков
    pub target_lang: Option<String>,
    pub source_lang: Option<String>,
    pub modified: bool,                  // есть несохранённые изменения
    pub undo: UndoStack,                 // на стороне src-tauri, не в rpy-core
}
```

### 3.2. Алгоритм парсера

1. **Препроцессинг** (`marker.rs`): у каждой строки отрезать хвостовой
   `# rpyedit-breakpoint` (regex `\s+# rpyedit-breakpoint\s*$`), запомнить в `markers`.
2. **Лексер строки** (`lexer.rs`): для непустой строки определить:
   - indent (только пробелы, как legacy `get_indentation`);
   - первое слово (keyword/identifier);
   - позиции строковых литералов: сканер с учётом `\"`, `\\`, `\n`, `\t`;
     отдельно детект `"""`/`'''` — если строка открывает multiline-литерал,
     все строки до закрывающей помечаются `multiline_block = true` и пропускаются;
   - является ли строка комментарием (`lstrip().starts_with('#')`).
3. **Стек контекстов** (`parser.rs`): как в legacy, но типизированный:
   `Vec<(indent, Ctx)>`, где `Ctx ∈ { Global, Label(name), Screen(name), Python,
   Translate(lang,id), TranslateStrings(lang), Menu, Image, Transform, Style, Define(name) }`.
   Pop: пока `line_indent <= top.indent`. Push: если найден блок-заголовок
   (`label/screen/python/translate/menu/image/transform/style/define`) с бо́льшим отступом.
4. **Извлечение Item** по контексту (порядок матчинга как в legacy):
   - `Python/Image/Transform/Style` → пропуск всех внутренних строк;
   - `Define(name)` → `RE_VAR_ASSIGN` на той же строке (`define x = "..."` — однострочник);
   - `$ var = "..."` в любом контексте (кроме python);
   - в `Screen`: `RE_SCREEN_PROP` → `RE_SCREEN_BUTTON` → `RE_SCREEN_LABEL` → `RE_SCREEN_TEXT_STMT`;
   - в `TranslateStrings`: `old "..."` (запоминается как OriginalRef), `new "..."` → Item;
   - в `Menu`: `"text":` → Choice;
   - в `Global/Label/Translate`: dialogue (identifier не в keyword-set) → narration.
   - Внутри `Translate` комментарий вида `# char "text"` / `# "text"` → OriginalRef
     для следующей translation-строки (механика legacy `translate_potential_original`).
   - `old`/`new` пары матчатся строго последовательно (legacy-правило).
5. **Span**: позиция текста внутри исходной строки (без кавычек). Для `_("...")`
   span начинается после `_("`, `quoted = false`.
6. **ItemKind vs legacy-типы**: таблица соответствия (единый источник истины —
   enum; устраняет дефект legacy №7):

| legacy type | ItemKind |
|---|---|
| dialogue | Dialogue |
| narration | Narration |
| choice | Choice |
| screen_button | ScreenButton |
| screen_label | ScreenLabel |
| screen_text_statement | ScreenTextStatement |
| screen_text_property | ScreenTextProperty |
| variable | Variable |
| translate_new | TranslateNew |

7. **Пустые строки**: редактируемы, если настройка `allow_empty_strings = true`
   (default true), либо это Variable.
8. **Uneditable-остаток**: строки, не распознанные ни одним правилом, остаются
   в `lines` нетронутыми; в UI их нет (принцип «не уверен — не трогай»).

### 3.3. Реконструкция (`reconstruct.rs`)

```rust
pub fn apply_edit(doc: &mut Document, item_id: ItemId, new_text: &str) -> EditResult
```

- `escaped = escape(new_text)`: сначала `\` → `\\`, затем `"` → `\"`
  (исправляет дефект legacy №8); переводы строк в тексте запрещены для
  однострочных видов (валидация возвращает warning).
- Новая строка: `line[..span.start] + escaped + line[span.end..]`.
- Суффикс после кавычки (комментарий, `:`, `(what=...)`) сохраняется автоматически —
  он лежит за пределами span.
- Roundtrip-инвариант: `serialize(parse(file)) == file` при отсутствии правок
  (с учётом EOL/BOM/финального `\n`).

### 3.4. Mode detection (`mode.rs`)

Порт `detect_file_mode`: полный парс; если есть `Screen`-контексты → `Direct`;
иначе если есть `Translate*` → `Translate`; иначе `Direct`.
Настройка `mode_selection_method`: `auto` — сразу результат; `manual` — фронт
показывает ModeSelectDialog с детектированным значением по умолчанию.

### 3.5. Поиск/замена (`search.rs`)

- Область: только `item.text` редактируемых Item (как legacy `find_text_in_item`).
- Опции: `regex: bool`, `case_sensitive: bool`.
- `find_next(doc, query, opts, from_item) -> Option<ItemId>` с циклическим переходом.
- `replace_one` / `replace_all` возвращают число замен; каждая замена идёт через
  `apply_edit` (единый путь → undo и модификация учитываются автоматически).

### 3.6. Вставка/удаление (`edit.rs`)

- `parse_single_line(raw) -> ParsedLine` — замена несуществующей legacy-функции;
  валидация: kind должен быть редактируемым.
- `insert_line(doc, after_item_id, raw)`: вставка отформатированной строки в `lines`,
  сдвиг `line_idx` последующих Item и `markers` (логика legacy `gui_action_handler.py:610–705`,
  но типобезопасно и с тестами).
- `delete_line(doc, item_id)`: зеркальная операция; маркер на удаляемой строке снимается.

---

## 4. rpy-rpa

Формат RPA: после magic `RPA-2.0 ` / `RPA-3.0 ` идёт 16-hex-offset заголовка
(у 3.x дополнительно 8-hex XOR-ключ). Заголовок — zlib-сжатый pickle-dict:
RPA-2.0 — `{path: (offset, length)}`; RPA-3.x — список сегментов
`{path: [(offset, length, prefix), ...]}` (одиночный tuple тоже принимается).
Файл = конкатенация сегментов `prefix_i + [offset_i .. offset_i+length_i]`;
в RPA-3.x `offset`/`length` XOR'ятся с ключом, `prefix` — нет. Проверено на
реальных RPA-3.0-архивах мода (`test-rpy/testmod`, тесты `crates/rpy-rpa/tests/real_mod.rs`).

- `pickle_subset.rs`: интерпретатор подмножества opcode'ов pickle v2
  (PROTO, EMPTY_DICT, EMPTY_LIST, MARK, SETITEMS/SETITEM, APPEND/APPENDS,
  SHORT_BINUNICODE/BINUNICODE/BINUNICODE8/UNICODE, SHORT_BINSTRING/BINSTRING,
  SHORT_BINBYTES/BINBYTES, BININT/BININT1/BININT2/LONG1/LONG4, BINFLOAT,
  TUPLE1-3/TUPLE, DICT, LIST, BUILD, memo BINPUT/BINGET/LONG_*, STOP).
  Важно: по спецификации pickle `BINUNICODE` — это opcode `'X'` (0x58, u32-длина),
  а протокол-0 UNICODE — `'V'` (0x56); 0x8D — BINUNICODE8. Ошибка на
  неподдерживаемом opcode → `RpaError::UnsupportedHeader`.
- `extract.rs`: извлечение с записью в относительные пути от расположения архива;
  конфликт существующих файлов → skip (если не `force`); маркер
  `<archive>.rpa.extracted_by_rpyedit` после успеха (совместимость с legacy).
- Поддержка RPA-3.1/3.2/3.3: магия принимается с семантикой 3.0; если у 3.2/3.3
  prefix окажется XOR'нутым — расширить в `header.rs` (реальных образцов нет).

---

## 5. IPC — спецификация (src-tauri)

Все команды: `#[tauri::command] async fn ... -> Result<T, AppError>`.
`AppError { code: String, message: String }` (коды: `E_IO`, `E_PARSE`, `E_NOT_FOUND`,
`E_VALIDATION`, `E_NETWORK`, `E_AUTH`, `E_RATE_LIMIT`, `E_MODEL_NOT_FOUND`,
`E_BLOCKED`, `E_SIDECAR`, `E_CANCELLED`, `E_INTERNAL`).

Идентификаторы: `DocId(u64)`, `ItemId(u64)`, `JobId(u64)` — сериализуются как числа/строки.

### 5.1. Документы (`commands/doc.rs`)

| Команда | Аргументы | Возврат |
|---|---|---|
| `doc_open` | `path, mode_hint: "auto"\|"direct"\|"translate"` | `{ doc_id, mode, meta: DocMeta, detected_mode }`; если hint=auto и method=manual — возвращает `detected_mode`, фронт открывает диалог и вызывает снова с выбором |
| `doc_close` | `doc_id` | `{ closed: bool, was_modified: bool }` (фронт сам спрашивает подтверждение до вызова) |
| `doc_save` | `doc_id` | `SaveReport { changed_lines }` |
| `doc_save_as` | `doc_id, path` | то же |
| `doc_save_all` | — | `Vec<{ doc_id, ok, error? }>` |
| `doc_get` | `doc_id` | `DocSnapshot { meta, items: Vec<ItemDto> }` (items пагинируются при >5000: `offset, limit`) |
| `doc_edit_item` | `doc_id, item_id, text` | `{ warnings: Vec<String> }`; валидация `[...]`-переменных |
| `doc_revert_items` | `doc_id, item_ids[]` | `{ reverted: usize }` |
| `doc_revert_all` | `doc_id` | `{ reverted: usize }` |
| `doc_insert_line` | `doc_id, after_item_id?, raw_line` | `{ item_id }` |
| `doc_delete_line` | `doc_id, item_id` | `{}` |
| `doc_undo` / `doc_redo` | `doc_id` | `{ applied: Option<OpName>, items_changed: Vec<ItemId> }` |
| `doc_toggle_marker` | `doc_id, item_id` | `{ has_marker: bool }` |
| `doc_clear_markers` | `doc_id` | `{ removed: usize }` |
| `doc_next_marker` | `doc_id, from_item_id` | `{ item_id? }` (циклически) |
| `doc_search_next` | `doc_id, query, regex, case_sensitive, from_item_id?` | `{ item_id? }` |
| `doc_replace` | `doc_id, item_id, query, replacement, regex, case_sensitive` | `{ replaced: usize }` + авто-переход к следующему |
| `doc_replace_all` | `doc_id, query, replacement, regex, case_sensitive` | `{ total, items_changed }` |

`DocMeta`: `{ path, output_path, mode, modified, item_count, markers_count,
detected_lang, target_lang, source_lang }`.

### 5.2. Сессия (`commands/session.rs`)

| `session_state` | — | `{ tabs: [{ doc_id, title, path, modified }], active: DocId? }` |
| `session_set_active` | `doc_id` | `{}` |
| `session_reorder` | `doc_id[]` | `{}` |

### 5.3. Проект (`commands/project.rs`)

| `project_open` | `path, auto_prepare: bool (из settings, если не передано)` | `{ tree_root, prep_report?: PrepReport, job_id? }` — подготовка идёт job'ом, фронт слушает события |
| `project_tree` | `path` | `{ entries: [{ name, path, is_dir }] }` (лениво по раскрытию, только `.rpy` + папки) |
| `project_prepare` | `path, force` | `{ job_id }` |

`PrepReport`: `{ rpa_processed, rpa_skipped, rpa_errors, rpa_error_details[],
rpyc_processed, rpyc_skipped, rpyc_errors, rpyc_error_details[],
unrpa_available, unrpyc_available, duration_ms }`.

### 5.4. ИИ / перевод (`commands/ai.rs`, `commands/translate.rs`) — scope 0.99

| `ai_providers` | — | `[{ id: "gemini"\|"openai_compat", configured: bool, models_cached? }]` |
| `ai_list_models` | `provider` | `{ models: String[] }` (кэш 5 мин) |
| `ai_refine` | `doc_id, item_id, instruction, provider, model, reasoning?` | `{ suggestion }` — контекст собирается в Rust (`prompt.rs`, ±`context_lines`); `reasoning` = `auto\|off\|low\|medium\|high` (пусто/нет → настройка `default_reasoning`) |
| `translate_languages` | — | `{ languages: [{ code, name }] }` (статическая таблица) |
| `translate_text` | `text, source, target` | `{ translation }` |
| `translate_batch` | `doc_id, item_ids[], source, target` | `{ job_id }` — в 0.99 выполняется через Google Translate |
| `translate_batch_cancel` | `job_id` | `{}` |

Batch AI-перевод через LLM (новые команды `translate_ai_*`, контекст, глоссарии,
память переводов) — линия 1.X, спецификация дополняется в Фазе 6.

### 5.5. Настройки (`commands/settings.rs`)

| `settings_get` | — | `Settings` (§7.1) |
| `settings_set` | `patch: Partial<Settings>` | `{ settings }` |
| `apikey_set` | `provider, key` | `{}` — только в keyring |
| `apikey_status` | `provider` | `{ present: bool, masked_tail?: "...abcd" }` |
| `apikey_delete` | `provider` | `{}` |
| `app_about` | — | `{ name, version, log_dir?, config_dir?, unrpyc_available }` (About-диалог, Фаза 5) |

### 5.6. События (Rust → фронт)

| Событие | Payload | Когда |
|---|---|---|
| `job://progress` | `{ job_id, done, total, message? }` | batch-перевод, подготовка проекта |
| `job://item_updated` | `{ job_id, doc_id, item_id, text }` | batch: строка переведена (фронт обновляет таблицу точечно) |
| `job://finished` | `{ job_id, report }` | завершение/отмена job'а |
| `app://doc_meta` | `{ doc_id, meta: DocMeta }` | изменился modified/title/lang |
| `app://net_status` | `{ online: bool }` | фоновый монитор сети |

---

## 6. src-tauri: подсистемы

### 6.1. Session (`session.rs`)
`Mutex<HashMap<DocId, Document>>` + `Vec<DocId>` (порядок вкладок) + `active: Option<DocId>`.
DocId монотонно растёт; закрытие вкладки удаляет документ из карты.
Никаких «индекс вкладки = идентификатор» (урок legacy №13).

### 6.2. Undo (`undo.rs`)
Операции: `EditText { item_id, before, after }`, `InsertLine { idx, line, item }`,
`DeleteLine { idx, line, item }`, `ToggleMarker { line, set }`, `ClearMarkers { set }`,
`Replace { changes: Vec<(ItemId, String, String)> }`.
Стек на документ, глубина ≤ 200, `redo` очищается при новой операции.
Группировка: подряд идущие `EditText` одного Item в течение 1 с склеиваются (печать).

### 6.3. Сохранение файлов
- Детект EOL по первой строке с `\r\n`; BOM — по первым байтам; финальный `\n`
  сохраняется как в оригинале.
- Запись: `path.with_extension("tmp")` → `rename` (атомарно). Ошибка → `E_IO`,
  документ остаётся modified.
- Маркеры инжектируются при записи (`marker.rs`).

### 6.4. Jobs (`jobs.rs`)
`HashMap<JobId, CancellationToken>` (tokio-util). Sequential-выполнение запросов
перевода с настраиваемой задержкой `batch_delay_ms`; обработка ошибок — в отчёт,
а не в падение job'а. Отмена проверяется перед каждым запросом.

### 6.5. Sidecar (`sidecar.rs`)
- Бинарник: `sidecar/unrpyc/rpyedit-unrpyc-<target-triple>` через `externalBin`.
- Протокол: запуск на каждый файл `--json <path.rpyc> --clobber`; stdout —
  одна JSON-строка `{"file", "status": "ok"|"skipped"|"error", "error"?, "out"?}`;
  stderr логируется через tracing. Таймаут 60 с/файл, 15 мин/проект.
- Параллелизм: `min(num_cpus, 4)` файлов одновременно (unrpyc в legacy был
  последовательным; параллельность ускорит, runpy-хаки больше не нужны — урок №11).

### 6.6. Настройки и безопасность
- JSON в `app_config_dir()` (Tauri), путь логируется при старте.
- API-ключи: `keyring` (Windows Credential Manager / Secret Service / Keychain);
  сервис `rpyedit`, аккаунт = provider. Ключ **никогда** не пишется в JSON и не логируется.
- Миграция legacy: при первом старте, если есть `~/.rpyedit/settings.json`,
  перенести не-ключевые поля (best effort), ключ перечитать попросить пользователя
  заново (безопасность).
- Tauri: CSP по умолчанию, `withGlobalTauri: false`, capabilities — только
  необходимые плагины (dialog). Фронт не имеет прямого fs-доступа — всё через команды.

---

## 7. Настройки

### 7.1. Схема (`Settings`, serde, версия `schema_version: 4`)

```jsonc
{
  "schema_version": 4,
  "mode_selection_method": "auto",        // "auto" | "manual" | null (спросить при первом запуске)
  "default_source_language": "en",
  "default_target_language": "ru",
  "default_provider": "gemini",           // gemini | openai_compat | null
  "default_model": "gemini-2.0-flash",
  "default_reasoning": "auto",            // auto | off | low | medium | high
  "openai_base_url": null,                // для openai_compat
  "use_detected_target_lang": true,
  "auto_prepare_project": true,
  "context_lines": 15,
  "request_delay_ms": 1000,
  "batch_delay_ms": 100,
  "allow_empty_strings": true,
  "theme": "system",                      // system | dark | light
  "ui_language": "system",                // system | ru | en
  "check_updates_on_start": true,         // Tauri updater (Фаза 5)
  "crash_reports": false,                 // opt-in локальный crash-лог при панике (без сети)
  "window": { "w": 1200, "h": 800, "maximized": false }
}
```

### 7.2. Совместимость с legacy
- Маркер `# rpyedit-breakpoint` — без изменений (файлы, правленые legacy, читаются 1:1).
- Файлы настроек не смешиваются: новый путь, миграция односторонняя.

---

## 8. Тестирование

### 8.1. Фикстуры rpy-core (`tests/fixtures/`)
Минимум 12 файлов, покрывающих:
1. `dialogue_basic.rpy` — диалоги с тегами/атрибутами (`e happy "..."`, `e "..." id x`).
2. `narration.rpy` — повествование, пустые строки `""`.
3. `menu.rpy` — menu с вложенными jump/if.
4. `screens.rpy` — text/textbutton/label/tooltip/alt/_().
5. `translate_strings.rpy` — translate X strings: old/new.
6. `translate_dialogue.rpy` — translate-блоки с `#` оригиналами.
7. `variables.rpy` — `$ x = "..."`, `define`, `default`.
8. `python_blocks.rpy` — init python: с кавычками внутри (должны игнорироваться).
9. `escaped.rpy` — `\"`, `\\`, интерполяции `[name]`, теги `{w}{p}`.
10. `multiline.rpy` — triple-quoted строки (uneditable, файл не портится).
11. `markers.rpy` — маркеры legacy во всех позициях.
12. `mixed_crlf.rpy` — CRLF + BOM.

### 8.2. Виды тестов
- **Roundtrip** (все фикстуры): `parse → serialize == оригинал`.
- **Kinds**: на каждый ItemKind — извлечение текста, span, реконструкция правки.
- **Edit**: insert/delete с пересчётом индексов/маркеров.
- **Search**: literal/regex/case; replace_all undo-совместимость.
- **rpy-rpa**: генерация синтетических RPA2/RPA3 в build-скрипте теста.
- **rpy-ai**: unit-тесты sanitize/prompt/классификации ошибок; сетевые вызовы —
  только mock (`wiremock` опционально).
- **src-tauri**: интеграционные тесты команд через Tauri mock-рантайм (doc_open/edit/save).
- **Frontend**: vitest для store/api-слоя и компонентов (e2e исключён решением сессии).

### 8.3. Качество
- `cargo fmt --check`, `cargo clippy -- -D warnings` (CI).
- `eslint --max-warnings 0`, `tsc --noEmit` (CI).
- Покрытие rpy-core отслеживается (`cargo llvm-cov`, порог 80%+ к M1).

---

## 9. Производительность

| Сценарий | Цель | Как |
|---|---|---|
| Открытие файла 10k строк | < 300 мс | парсер O(n), без регэксп-бэктрекинга на горячих путях |
| Таблица 10k+ строк | 60 fps скролл | TanStack Virtual (рендер ~50 видимых строк) |
| Save 10k строк | < 100 мс | одна сборка Vec<String>, атомарная запись |
| Подготовка проекта (100 rpyc) | прогресс с 1-го файла | параллельный sidecar, события |
| AI-запрос | UI не ждёт | async + спиннер/статус |

---

## 10. Логирование и диагностика

- `tracing`: уровни; файл-лог `app_log_dir()/rpyedit.log`, ротация 5×1 МБ.
- В лог: команды IPC (без текстов ключей!), ошибки sidecar, тайминги парсинга.
- Фронт: консоль webview только в dev; пользовательские ошибки — тосты/диалоги.
- About-диалог: версия, путь к логу, статус провайдеров.
