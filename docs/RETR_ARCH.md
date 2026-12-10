# RETR_ARCH.md — Архитектура и план перехода к ReTR (ITE)

> **ReTR** — *Integrated Translation Environment (ITE) for Ren'Py*.
> Эволюция `rpyEdit 0.99` от табличного редактора `.rpy` к AI-native среде перевода визуальных новелл: `tl`-конвейер из AST, двухслойная проектная БД с Review/Merge, детерминированный QA-линтер, встроенный MCP-сервер и единая панель агента для встроенных API-эндпоинтов и внешних harness-сред (Claude Code, Codex, Antigravity, OpenCode и др.).

Связанные документы:
- [ARCH.md](ARCH.md) — текущая архитектура `rpyEdit 0.99` (база, поверх которой идёт переход).
- [BRAINSTORM.md](BRAINSTORM.md) — исходные рассуждения по `tl-first` и ограничениям regex-парсера.
- [EVAL.md](EVAL.md) — аудит `0.99.0`.

---

## 1. Позиционирование и инженерные принципы

### 1.1. Идентификаторы продукта
- **Display-имя:** `ReTR` (*Integrated Translation Environment for Ren'Py*).
- **Внутренние идентификаторы:** `retr`, bundle id `com.retr.app`, keyring service `retr`, лог-файл `retr.log`, sidecar `retr-unrpyc` (env `RETR_UNRPYC_BIN`).
- **Служебная папка проекта:** `<game_root>/.retr/` (SQLite БД `project.db`, кэш извлечённых `.rpyc`/контекста `cache/`, временные MCP-конфиги). Папка `game/` самой игры не замусоривается временными декомпилятами.

### 1.2. Шесть нерушимых принципов
1. **`tl`-only перевод:** вся локализация ведётся в каноническом формате `game/tl/<lang>/*.rpy`. Старый `direct`-режим переосмыслен в инструмент **Fan/Mod Prep** (поиск хардкода, обёртка в `_()`, авто-шрифты/активатор языка).
2. **Rust + SQLite — единственный источник истины:** ни встроенный агент, ни внешний harness **не редактируют `.rpy`-файлы напрямую**. Вся запись на диск идёт через lossless-слой `rpy-core`, а внешние harness'ы ограничиваются по правам доступа к ФС и не видят абсолютных путей игры.
3. **Двухслойное состояние с версионированием и без спама:** текущая рабочая версия (`entries` с `rev`) и буфер предложенных правок (`staged_edits` с поддержкой нескольких кандидатов и детекта конфликтов) разделены в БД. Техническая валидность (`QA`) и литературная вычитка (`draft` vs `approved`) строго разделены.
4. **Единый MCP-контракт и единый Batch-конвейер:** встроенный `API Endpoint` и стартовая пятёрка внешних harness'ов (**Antigravity, Claude Code, Codex, OpenCode, pi**) работают через одни и те же инструменты **ReTR MCP Server** и поддерживаются как в интерактивном чате, так и в возобновляемом `BatchEngine`.
5. **Полноценный цикл проверки через Ren'Py SDK / движок игры:** ReTR не ограничивается генерацией `tl` — при наличии SDK или бинарника игры даёт запуск игры на целевом языке, прыжок к сцене (`Jump to Label`), hot-reload и штатный `renpy lint` в панель QA.
6. **Отказ от хрупких костылей:** удаляются бесплатный Google Translate (`client=gtx`), блокирующий UI `netmon` по `8.8.8.8:53` и запись служебных комментариев `# rpyedit-breakpoint` в `.rpy`.

---

## 2. Общая архитектура и карта крейтов

```
┌────────────────────────────────────────────────────────────────────────────┐
│  Frontend (React + TypeScript, 3-колоночный ITE Workbench)                 │
│  ┌──────────────────┐  ┌─────────────────────────┐  ┌───────────────────┐  │
│  │ Left Sidebar     │  │ Center Workbench        │  │ Right Agent Panel │  │
│  │ • Files & Scenes │  │ • Filters & Merge Bar   │  │ • Driver/Model    │  │
│  │ • Bible (Chars/  │  │ • Virtualized Table     │  │ • Streaming Chat  │  │
│  │   Glossary/Rules)│  │   + Inline Diff (✓ / ✕) │  │ • Tool Cards      │  │
│  │ • QA Issues      │  │ • Inline Ctrl+K         │  │ • Batch Progress  │  │
│  │ • Fan/Mod Prep   │  │                         │  │ • Checkpoints     │  │
│  └────────┬─────────┘  └────────────┬────────────┘  └─────────┬─────────┘  │
│           └─────────────────────────┼─────────────────────────┘            │
│                           Tauri v2 IPC (commands + events)                 │
└─────────────────────────────────────┼──────────────────────────────────────┘
┌─────────────────────────────────────┴──────────────────────────────────────┐
│  src-tauri (retr-app)                                                      │
│  • IPC Commands (project, review, bible, qa, agent, endpoints, prep)       │
│  • Session & Settings (JSON + OS Keyring)                                  │
│  • Job Registry & Cancellation                                             │
│  • Sidecar Runner (batch pool + CREATE_NO_WINDOW) ──► retr-unrpyc (Python) │
├────────────────────────────────────────────────────────────────────────────┤
│  Workspace Crates:                                                         │
│  ┌─────────────┐ ┌─────────────┐ ┌──────────────┐ ┌──────────────────────┐ │
│  │ rpy-rpa     │ │ rpy-core    │ │ retr-project │ │ retr-qa              │ │
│  │ RPA 2/3     │ │ Lossless    │ │ SQLite WAL,  │ │ [vars], {tags},      │ │
│  │ extract     │ │ tl/prep I/O │ │ Merge, TM,   │ │ glossary, length,    │ │
│  │             │ │             │ │ Checkpoints  │ │ LLM-artifact checks  │ │
│  └─────────────┘ └─────────────┘ └──────┬───────┘ └──────────┬───────────┘ │
│  ┌──────────────────────────────────────┴────────────────────┴───────────┐ │
│  │ retr-mcp (In-process service + local MCP Server: stdio / HTTP-SSE)    │ │
│  └──────────────────────────────────────┬────────────────────────────────┘ │
│  ┌──────────────────────────────────────┴────────────────────────────────┐ │
│  │ retr-agent                                                            │ │
│  │ • BuiltinApiDriver (rpy-ai: unified API Endpoints + SSE + tool loop)  │ │
│  │ • BatchEngine (scene-chunked LLM pipeline + auto-QA retry)            │ │
│  │ • External Harness Drivers: Acp (Antigravity/OpenCode),               │ │
│  │   ClaudeCode, Codex, PiRpc (pi)                                       │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2.1. Ревизия существующей кодовой базы (`rpyEdit 0.99` → `ReTR`)

| Компонент | Решение | Что делаем |
|---|---|---|
| `crates/rpy-rpa` | **Оставляем** | Нативная распаковка RPA 2.0/3.0 — готова и проверена. Добавляем опцию распаковки в `.retr/cache/` вместо `game/`. |
| `sidecar/unrpyc` | **Расширяем** | Переименовываем в `retr-unrpyc`. Добавляем режимы `--generate-tl` и `--extract-context`; передаём файлы пачками (а не 1 процесс на файл) + `CREATE_NO_WINDOW` на Windows. |
| `crates/rpy-core` | **Оставляем + чиним** | Lossless-чтение/запись `tl`-файлов и точечное оборачивание в `_()` для Fan Prep. Фиксим закавыченных спикеров, `\%`-экранирование, `python hide:`, именованные `menu`. Убираем запись `# rpyedit-breakpoint` (оставляем только read-only очистку при импорте). |
| `crates/rpy-ai` | **Рефакторим** | Удаляем `gtranslate.rs` и `netmon.rs`. Объединяем `gemini.rs` и `openai_compat.rs` в профили **API Endpoint** (+ Anthropic), добавляем SSE-стриминг и tool calling. Фиксим утечку ключа Gemini (`x-goog-api-key`), `thought: true`, `E_AUTH` на `"invalid"`, вендорные reasoning-поля. |
| `crates/retr-project` | **Новый крейт** | SQLite (WAL, `rusqlite` bundled), схема `entries` / `staged_edits` / `bible` / `checkpoints` / `tm`, Merge-движок, sync в `game/tl/<lang>/*.rpy`. |
| `crates/retr-qa` | **Новый крейт** | Детерминированный QA-линтер для Ren'Py-переводов. |
| `crates/retr-mcp` | **Новый крейт** | Набор предметных инструментов Ren'Py + локальный MCP-сервер. |
| `crates/retr-agent` | **Новый крейт** | `AgentDriver`, встроенный API-агент, `BatchEngine`, драйверы ACP / Claude Code / Codex. |
| `frontend/` | **Пересобираем UI** | Оставляем стек (React, TS, Zustand, TanStack Virtual, i18next, темы). Убираем `TranslateDialog`, `AiEditDialog`, `ModeSelectDialog`; строим 3-колоночный ITE Workbench с Review/Merge и панелью агента. |
| `legacy/` | **Удаляем** | После тега `v0.99.0` (или переноса в архивную ветку) убираем из `main`. |

---

## 3. Конвейер `tl`-only и переосмысленный Fan/Mod Prep

### 3.1. Импорт игры без замусоривания `game/`
1. Пользователь выбирает папку игры (`<game_root>`).
2. ReTR создаёт `<game_root>/.retr/` и запускает фоновый job подготовки:
   - Индексирует существующие `game/tl/<lang>/*.rpy` (если уже есть).
   - Распаковывает `.rpa` во временный/проектный кэш `.retr/cache/unpacked/` (**сначала RPA, потом сбор `.rpyc`** — закрываем баг порядка в `prepare.rs`).
   - Прогоняет `.rpyc` через `retr-unrpyc --generate-tl <lang> --out <game_root>/game/tl/<lang> --context-out .retr/cache/context.json` (с merge-семантикой: существующие переводы в `tl/` не затираются!).
   - Опционально (Tier-2): если у пользователя установлен Ren'Py SDK, позволяет использовать сам движок для генерации `tl`.
3. `retr-project` парсит `game/tl/<lang>/*.rpy`, связывает каждый `tl_id` со сценарным контекстом из `context.json` (`label`, `show`, `scene`, `play`, определения `Character(...)`) и заполняет SQLite.

> **Почему `context.json` из AST так важен:** в сыром `tl`-файле видны только голые реплики (`# e "Wait..."`). Вместе с ремарками из AST (`scene hallway_night`, `show eileen shocked`, `play sound door_slam`) агент понимает интонацию, обстановку и эмоции сцены — как настоящий переводчик, играющий в игру.

### 3.2. Режим Fan / Mod Prep (переосмысленный `direct`)
Для игр и модов без официальной поддержки `tl`:
1. **Сканер непереводимого хардкода:** проходит по AST `.rpyc` (или `.rpy` в `game/`) и находит строки, которые не попали в `tl` — голые литералы в `screen` (`textbutton "Play"`), `Character("Eileen")`, `define`, `renpy.notify("...")`.
2. **Безопасное оборачивание в `_()`:** пользователь видит список найденных строк с diff'ом; по подтверждению ReTR делает резервную копию в `.retr/backups/` и оборачивает выбранные литералы в `_("...")` через lossless `rpy-core`, после чего регенерирует `tl` — строки попадают в обычный контур перевода.
3. **Bootstrap для «пиратских» переводов (`game/tl/<lang>/zz_retr_bootstrap.rpy`):**
   - принудительная активация языка (`define config.language = "<lang>"`) для игр без меню смены языка;
   - генерация шрифтового override-блока (подстановка шрифта с поддержкой кириллицы/целевого алфавита против квадратиков-«тофу»).
   - Полностью обратимо: удалил один файл — игра вернулась в исходное состояние.
4. **Direct Patch Fallback (крайний случай):** для отдельных строк с жёстким Python-хардкодом — изолированный список прямых патч-записей поверх `rpy-core`, без возврата к двойной архитектуре редактора.

### 3.3. Интеграция с Ren'Py SDK и рантаймом игры (Run / Lint / Hot Reload)
SDK остаётся опциональным (базовый перевод и генерация `tl` из AST работают и без него), но при указании пути к Ren'Py SDK или автодетекте исполняемого файла внутри папки игры открывается полноценный цикл разработки ITE:
1. **Run Game (кнопка `▶` в TopBar):** запуск игры сразу на целевом языке (`RENPY_LANGUAGE=<lang>` / bootstrap) с живым логом `stdout/stderr` в нижней консоли.
2. **Jump to Label (интерактивная проверка сцены):** опциональный временный dev-хук `game/tl/<lang>/zz_retr_dev.rpy` (включается только в dev-запуске и удаляется перед релизным экспортом), позволяющий стартовать или перепрыгивать сразу на редактируемую сцену `label` и включающий `config.developer = True`.
3. **Hot Reload:** после `Sync to tl/` пользователь может перезагрузить скрипты в запущенной игре (`Shift+R` / автоматический триггер) без полного перезапуска и сразу увидеть, влезает ли текст в диалоговое окно и кнопки.
4. **Штатный `renpy lint`:** запуск `renpy <game_root> lint` из ReTR, парсинг ошибок/предупреждений и вывод в ту же панель **QA** рядом с правилами `retr-qa`.
5. **Tier-2 `Generate Translations`:** если SDK подключён, ReTR может использовать штатный генератор `tl` самого движка, а `retr-unrpyc --generate-tl` работает как встроенный fallback без внешних зависимостей.

---

## 4. Модель данных проекта (`.retr/project.db`)

SQLite в режиме `WAL` + `foreign_keys = ON` (`rusqlite` с фичей `bundled`).
Вместо динамического создания отдельных SQL-таблиц под каждый файл используются **фиксированные таблицы с `file_id`**: это даёт мгновенный полнотекстовый поиск по проекту (FTS5), простые миграции и атомарные транзакции мерджа.

```sql
-- Метаданные проекта и «Библия перевода»
CREATE TABLE project_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
-- Ключи: schema_version, game_root, source_lang, target_lang, style_rules_md, last_exported_at

-- Индекс файлов game/tl/<lang>/*.rpy
CREATE TABLE files (
    id              INTEGER PRIMARY KEY,
    rel_tl_path     TEXT NOT NULL UNIQUE,   -- напр. "script.rpy" внутри game/tl/<lang>/
    source_rpy_path TEXT,                   -- исходный файл игры, если известен
    disk_sha256     TEXT NOT NULL,          -- для детекта внешних правок на диске
    dirty_export    INTEGER NOT NULL DEFAULT 0,
    updated_at      INTEGER NOT NULL
);

-- Слой 1: Текущая рабочая версия перевода
CREATE TABLE entries (
    id              INTEGER PRIMARY KEY,
    file_id         INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    order_index     INTEGER NOT NULL,       -- порядок отображения в файле
    tl_id           TEXT,                   -- напр. "start_e888f81b" (NULL для strings)
    block_kind      TEXT NOT NULL,          -- 'dialogue' | 'narration' | 'string' | 'choice'
    scene_label     TEXT,                   -- имя label/screen из контекста
    speaker_tag     TEXT,                   -- тег персонажа ('e', 'm', NULL)
    original_text   TEXT NOT NULL,          -- оригинал (комментарий или old)
    current_text    TEXT NOT NULL,          -- текущая рабочая версия перевода
    rev             INTEGER NOT NULL DEFAULT 1, -- монотонный счётчик версий (оптимистическая блокировка)
    context_json    TEXT,                   -- ремарки Ren'Py перед строкой (show/scene/play)
    review_status   TEXT NOT NULL DEFAULT 'untranslated',
                                            -- 'untranslated' | 'draft' | 'ai_reviewed' | 'approved'
    qa_status       TEXT NOT NULL DEFAULT 'ok',
                                            -- 'ok' | 'warning' | 'error' (техническая корректность отдельно от вычитки!)
    qa_json         TEXT NOT NULL DEFAULT '[]',
    bookmarked      INTEGER NOT NULL DEFAULT 0,
    updated_at      INTEGER NOT NULL,
    UNIQUE(file_id, tl_id, order_index)
);

-- Слой 2: Буфер предложенных правок (поддержка нескольких кандидатов и детекта конфликтов)
CREATE TABLE staged_edits (
    id              INTEGER PRIMARY KEY,
    entry_id        INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    base_rev        INTEGER NOT NULL,       -- entries.rev в момент генерации правки (для детекта stale/conflict)
    proposed_text   TEXT NOT NULL,
    reason          TEXT,                   -- краткое пояснение агента (опционально)
    qa_status       TEXT NOT NULL DEFAULT 'ok',
    qa_json         TEXT NOT NULL DEFAULT '[]',
    state           TEXT NOT NULL DEFAULT 'pending',
                                            -- 'pending' | 'accepted' | 'rejected' | 'superseded'
    created_at      INTEGER NOT NULL
);
CREATE INDEX idx_staged_entry_pending ON staged_edits(entry_id, state);

-- Возобновляемая очередь массового перевода (общая для API Endpoint и внешних harness)
CREATE TABLE batch_jobs (
    id              INTEGER PRIMARY KEY,
    driver_kind     TEXT NOT NULL,          -- 'builtin_api' | 'acp' | 'claude_code' | 'codex' | 'pi_rpc'
    profile_id      TEXT,                   -- endpoint_id или harness profile
    model           TEXT,
    status          TEXT NOT NULL,          -- 'running' | 'paused' | 'rate_limited' | 'completed' | 'cancelled' | 'failed'
    config_json     TEXT NOT NULL,          -- размер чанка, max_retries, scope
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);

CREATE TABLE batch_chunks (
    id              INTEGER PRIMARY KEY,
    job_id          INTEGER NOT NULL REFERENCES batch_jobs(id) ON DELETE CASCADE,
    file_id         INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    scene_label     TEXT,
    entry_ids_json  TEXT NOT NULL,          -- упорядоченный список entry_id в чанке
    status          TEXT NOT NULL DEFAULT 'pending',
                                            -- 'pending' | 'running' | 'qa_retry' | 'done' | 'failed'
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    updated_at      INTEGER NOT NULL
);

-- Библия: карточки персонажей
CREATE TABLE characters (
    tag             TEXT PRIMARY KEY,       -- тег в Ren'Py ('e', 'monika')
    original_name   TEXT NOT NULL,
    translated_name TEXT NOT NULL,
    gender          TEXT,                   -- 'f' | 'm' | 'nb' | 'unknown'
    speech_style    TEXT,                   -- тон, речевые привычки
    addressing_json TEXT NOT NULL DEFAULT '{}', -- {"mc": "ты", "teacher": "вы"}
    notes           TEXT
);

-- Библия: глоссарий терминов
CREATE TABLE glossary (
    id                 INTEGER PRIMARY KEY,
    source_term        TEXT NOT NULL UNIQUE,
    target_term        TEXT NOT NULL,
    case_sensitive     INTEGER NOT NULL DEFAULT 0,
    forbidden_json     TEXT NOT NULL DEFAULT '[]', -- нежелательные кальки
    notes              TEXT
);

-- Сессии чата внутри проекта (неограниченное число основных сессий + дочерние чаты субагентов/воркеров чанков)
CREATE TABLE chat_sessions (
    id                  INTEGER PRIMARY KEY,
    title               TEXT NOT NULL,
    kind                TEXT NOT NULL DEFAULT 'main', -- 'main' | 'subagent' | 'batch_worker'
    parent_session_id   INTEGER REFERENCES chat_sessions(id) ON DELETE CASCADE,
    batch_job_id        INTEGER REFERENCES batch_jobs(id) ON DELETE SET NULL,
    batch_chunk_id      INTEGER REFERENCES batch_chunks(id) ON DELETE SET NULL,
    driver_kind         TEXT,               -- 'builtin_api' | 'acp' | 'claude_code' | 'codex' | 'pi_rpc'
    profile_id          TEXT,
    model               TEXT,
    external_session_id TEXT,               -- ID сессии внешнего harness'а для resume
    status              TEXT NOT NULL DEFAULT 'idle', -- 'idle' | 'running' | 'completed' | 'failed' | 'cancelled'
    tokens_in           INTEGER NOT NULL DEFAULT 0,
    tokens_out          INTEGER NOT NULL DEFAULT 0,
    context_used        INTEGER NOT NULL DEFAULT 0,
    context_limit       INTEGER NOT NULL DEFAULT 0,
    created_at          INTEGER NOT NULL,
    updated_at          INTEGER NOT NULL
);
CREATE INDEX idx_chat_sessions_parent ON chat_sessions(parent_session_id);

-- Персистентная история сообщений, вызовов инструментов и карточек в каждой сессии / чате субагента
CREATE TABLE chat_messages (
    id              INTEGER PRIMARY KEY,
    session_id      INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    role            TEXT NOT NULL,          -- 'user' | 'assistant' | 'tool' | 'system'
    content         TEXT NOT NULL DEFAULT '',
    tool_calls_json TEXT,                   -- вызовы MCP-инструментов и их результаты
    attachments_json TEXT,                  -- прикреплённые entry_id / scene / file
    created_at      INTEGER NOT NULL
);
CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, id);

-- Журнал запусков агента и батч-перевода
CREATE TABLE agent_runs (
    id              INTEGER PRIMARY KEY,
    session_id      INTEGER REFERENCES chat_sessions(id) ON DELETE SET NULL,
    driver_kind     TEXT NOT NULL,          -- 'builtin_api' | 'batch' | 'acp' | 'claude_code' | 'codex' | 'pi_rpc'
    model           TEXT,
    summary         TEXT,
    status          TEXT NOT NULL,          -- 'running' | 'completed' | 'cancelled' | 'failed'
    tokens_in       INTEGER DEFAULT 0,
    tokens_out      INTEGER DEFAULT 0,
    started_at      INTEGER NOT NULL,
    finished_at     INTEGER
);

-- Чекпоинты для отката любого мерджа/батча/правки Библии в 1 клик
CREATE TABLE checkpoints (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL DEFAULT 'entries', -- 'entries' | 'bible'
    label           TEXT NOT NULL,          -- напр. "Merge day1.rpy (48 строк)" или "Agent: обновлена Библия"
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    created_at      INTEGER NOT NULL
);

CREATE TABLE checkpoint_deltas (
    checkpoint_id   INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    entry_id        INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    before_text     TEXT NOT NULL,
    after_text      TEXT NOT NULL,
    before_status   TEXT NOT NULL,
    after_status    TEXT NOT NULL,
    PRIMARY KEY (checkpoint_id, entry_id)
);

-- Журнал ревизий Библии (правила, персонажи, глоссарий) для версионирования и отката
CREATE TABLE bible_revisions (
    id              INTEGER PRIMARY KEY,
    checkpoint_id   INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    section         TEXT NOT NULL,          -- 'rules' | 'character' | 'glossary'
    item_key        TEXT NOT NULL,          -- 'style_rules_md' | character.tag | glossary.source_term
    before_json     TEXT,                   -- NULL если элемент создан впервые
    after_json      TEXT,                   -- NULL если элемент удалён
    created_at      INTEGER NOT NULL
);

-- Translation Memory (повторное использование проверенных сегментов)
CREATE TABLE tm_entries (
    normalized_orig TEXT PRIMARY KEY,
    original_text   TEXT NOT NULL,
    translated_text TEXT NOT NULL,
    hits            INTEGER NOT NULL DEFAULT 1,
    updated_at      INTEGER NOT NULL
);

-- Точечный резолв / игнорирование QA-находки для конкретной строки (привязано к rev!)
CREATE TABLE qa_resolutions (
    id              INTEGER PRIMARY KEY,
    entry_id        INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    qa_code         TEXT NOT NULL,          -- напр. 'QA_UNTRANSLATED', 'QA_LENGTH_OVERFLOW'
    action          TEXT NOT NULL,          -- 'ignore' | 'resolved' | 'needs_human_review'
    entry_rev       INTEGER NOT NULL,       -- при изменении текста (rev++) резолв автоматически устаревает
    reason          TEXT NOT NULL,          -- обязательное пояснение человека или агента
    created_by      TEXT NOT NULL,          -- 'human' | 'agent'
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    created_at      INTEGER NOT NULL,
    UNIQUE(entry_id, qa_code)
);

-- Проектные правила подавления QA (версионируются через checkpoints + bible_revisions, section='qa_rule')
CREATE TABLE qa_suppression_rules (
    id              INTEGER PRIMARY KEY,
    qa_code         TEXT NOT NULL,          -- код правила QA (или '*' только для warning)
    scope           TEXT NOT NULL,          -- 'project' | 'file' | 'scene' | 'speaker' | 'block_kind'
    scope_value     TEXT,                   -- имя файла / label / тег персонажа / block_kind
    pattern_type    TEXT NOT NULL,          -- 'exact_orig' | 'contains_orig' | 'regex_orig' | 'glossary_term' | 'length_ratio'
    pattern_value   TEXT NOT NULL,          -- строка/regex/термин или порог (напр. "3.0")
    reason          TEXT NOT NULL,
    enabled         INTEGER NOT NULL DEFAULT 1,
    created_by      TEXT NOT NULL,          -- 'human' | 'agent'
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    created_at      INTEGER NOT NULL
);
```

### 4.1. Механика Review, Конфликтов, Качества и Merge
- **Фиксация `base_rev` при чтении, а не при записи:** `read_scene` / `search_entries` всегда возвращают текущий `rev` каждой реплики, а `retr-mcp` дополнительно запоминает `last_read_rev` по паре `(session_id, entry_id)` на стороне сервера. При вызове `stage_edits` в `staged_edits.base_rev` записывается именно `last_read_rev` (или явно переданный `expected_rev`). Если пользователь успел отредактировать строку *во время* генерации (`entries.rev > base_rev`), правка сразу создаётся как **конфликтная (`stale`)**, а агент получает предупреждение в ответе `stage_edits`.
- **Ретраи внутри одного запуска не плодят конкурентов:** действует инвариант — **не более одного `pending`-кандидата на пару `(entry_id, run_id)`**. Если агент в рамках того же `run_id` (или QA-ретрая в `BatchEngine`) присылает исправленный перевод для той же строки, его собственная предыдущая неудачная попытка автоматически переводится в `superseded`. Конкурирующие варианты (`1/2`) возникают **только между разными запусками (`run_id`)**.
- **Версионирование Библии перевода:** любая правка `style_rules_md`, `characters` или `glossary` со стороны агента (`update_bible_rules`, `upsert_character`, `upsert_glossary_term`) автоматически пишет снимок «до / после» в `bible_revisions` с привязкой к `checkpoints` (откат в 1 клик из общей ленты чекпоинтов). В настройках проекта доступна политика `bible_write_policy: "checkpoint" | "read_only"` (на случай, если пользователь запрещает агенту менять утверждённую Библию).
- **Разделение технической корректности и литературного качества:**
  - `qa_status` (`ok | warning | error`) отражает **только техническую валидность** (теги, `[vars]`, глоссарий, экранирование).
  - `review_status` (`untranslated | draft | ai_reviewed | approved`) отражает **статус литературной вычитки**.
  - Принятие машинных правок пакетом (**Accept Clean → Draft**) переводит строки в `draft`, **никогда не выставляя `approved`** — их уже можно экспортировать и тестировать в игре, но они остаются видны в фильтре *«Не вычитано (Draft)»* для последующей редактуры. Финальный `approved` ставит только человек (явным действием `Approve`).
- **Конкурентное редактирование и конфликты:**
  - Если несколько разных запусков (`run_id`) предложили правки для одного `entry_id`, все они хранятся как отдельные `pending`-кандидаты — в UI-ячейке доступен переключатель вариантов (`1/2`, автор запуска, причина); при принятии одного остальные переводятся в `superseded`.
  - Если `base_rev < entries.rev`, предложение помечается как **устаревшее / конфликтное (`stale`)** и исключается из массовых мерджей — принимается только вручную через 3-way сравнение (`было → текущее → предложено`).
- **Merge-операции (все транзакционные + автоматически создают `checkpoint`):**
  - `accept_single(staged_id, override_text?, mark_approved: bool)` — принять конкретный вариант (опционально поправив текст на лету и/или сразу поставив `approved`).
  - `accept_scope(Scene | File | All, clean_only: bool)` — массовый мердж в статус `draft`. Пропускает строки с конфликтами (`stale`), с >1 конкурирующим кандидатом, а при `clean_only = true` — и любые строки с `qa_status != 'ok'`.
  - `reject_scope(StagedId | Entry | Scene | File | All)` — отклонить предложения без изменения `entries`.
  - `approve_entries(entry_ids[])` — отметить строки как литературно вычитанные человеком.
  - `rollback_checkpoint(checkpoint_id)` — откатить мердж реплик (`checkpoint_deltas`, с инкрементом `entries.rev`) либо правку Библии (`bible_revisions`).
- **Синхронизация на диск (`export_tl`):** по кнопке *Sync / Save* (или автоматически после Merge, опция в настройках) `retr-project` прогоняет dirty-файлы через lossless `rpy-core` и атомарно записывает `game/tl/<lang>/*.rpy`. Если файл изменили снаружи (`disk_sha256` не совпал), ReTR предупреждает и предлагает безопасный reload/merge.

---

## 5. Детерминированный QA-линтер (`crates/retr-qa`)

Работает синхронно за миллисекунды и на каждый `stage_edits`, и на ручную правку. Каждая находка имеет `severity: Error | Warning`, `code` и человекочитаемое сообщение:

| Код | Severity | Что проверяет |
|---|---|---|
| `QA_VAR_MISMATCH` | Error | Мультимножество интерполяций `[var]` / `[var!t]` отличается от `original_text`. |
| `QA_TAG_MISMATCH` | Error | Потеряны или сломаны Ren'Py-теги `{i}...{/i}`, `{b}`, `{color=...}`, `{w}`, `{p}`, `{nw}`, `{fast}`, `{cps=...}` (проверка баланса открывающих/закрывающих). |
| `QA_ESCAPE_BROKEN` | Error | Неэкранированные переносы, сломанные `\%`, `\[`, `\{` или лишние кавычки вокруг всей строки. |
| `QA_EMPTY` | Error | Пустой перевод при непустом оригинале. |
| `QA_LLM_ARTIFACT` | Warning | Мета-текст модели (*«Перевод:»*, *«Here is the translation»*, markdown-кавычки ```` ``` ````). |
| `QA_UNTRANSLATED` | Warning | Перевод совпадает с оригиналом (кроме коротких имён/междометий `...`, `?!`). |
| `QA_GLOSSARY_MISS` | Warning | В оригинале есть термин из `glossary`, но в переводе нет `target_term` (или найден вариант из `forbidden_json`). |
| `QA_LENGTH_OVERFLOW` | Warning | Для `block_kind = 'string'` (кнопки/UI) длина перевода > 2.2× оригинала. |

### 5.1. Резолв, игнорирование и правила подавления QA (Человек + Агент)
Чтобы ложные срабатывания (например, оставленное латиницей имя/междометие `OK`, намеренная игра слов или длинная кнопка в конкретном экране) не засоряли панель QA, поддерживаются три уровня управления — доступные **и человеку в UI, и агенту через `retr-mcp`**:

1. **Точечный резолв / игнорирование (`qa_resolutions`):**
   - Для пары `(entry_id, qa_code)` можно выставить `resolved` / `ignore` с обязательным пояснением `reason`.
   - Привязывается к текущему `entries.rev`: если строка позже будет отредактирована (`rev` вырастет), QA автоматически перепроверит её заново, чтобы скрытая проблема не «залипла» на сломанном тексте.
2. **Проектные правила исключений (`qa_suppression_rules`):**
   - Структурированные правила «при каких условиях этот `qa_code` не должен срабатывать»: по области (`project` / `file` / `scene` / `speaker` / `block_kind`) и паттерну (`exact_orig`, `contains_orig`, `regex_orig`, `glossary_term`, кастомный `length_ratio`).
   - Примеры: не считать `QA_UNTRANSLATED` для `Doki Doki` / `OK` по проекту; разрешить `length_ratio = 3.0` для `screen:history`; отключить `QA_GLOSSARY_MISS` для термина в конкретной сцене.
   - Версионируются в общей ленте `checkpoints` (`bible_revisions`, `section = 'qa_rule'`) — любое правило, добавленное агентом, откатывается в 1 клик.
3. **Инвариант безопасности для агентов (anti-cheating guardrail):**
   - **`Warning`-находки** (`QA_UNTRANSLATED`, `QA_GLOSSARY_MISS`, `QA_LENGTH_OVERFLOW`, `QA_LLM_ARTIFACT`) агент может точечно резолвить/игнорировать или закрывать проектным `qa_suppression_rule` с обязательным `reason` (через чекпоинт, с учётом `bible_write_policy`).
   - **Критические `Error`-находки** (`QA_VAR_MISMATCH`, `QA_TAG_MISMATCH`, `QA_ESCAPE_BROKEN`, `QA_EMPTY`), способные уронить движок Ren'Py, **человек** может проигнорировать принудительно, а **агент не имеет права молча подавлять** — агент обязан исправить перевод либо пометить находку как `needs_human_review` с объяснением (статус `error` сохраняется до подтверждения человеком).
4. **UI в Workbench:** в панели QA и на бейджах строк — действия `✓ Резолвить`, `Игнорировать`, `+ Правило исключения`, фильтр *«Показать скрытые»* и редактор списка правил QA.

---

## 6. ReTR MCP Server (`crates/retr-mcp`)

Обеспечивает единый предметный API и для встроенного агента (in-process вызовы), и для внешних harness'ов (локальный MCP-сервер).

### 6.1. Инструменты (13 tools — компактная и полная поверхность)

| Инструмент | Аргументы | Назначение |
|---|---|---|
| `project_overview` | — | Статистика проекта: языки, файлы, % переведено, кол-во `staged_edits`, кол-во QA-проблем, размер Библии. |
| `list_scenes` | `file_id?`, `only_untranslated?`, `only_qa_issues?` | Список файлов и сцен (`label`) со счётчиками строк и статусами. |
| `read_scene` | `file_id`, `scene_label?`, `offset?`, `limit?` (default 50) | Возвращает реплики сцены (`entry_id`, `speaker`, `original`, `current`, `staged?`, `qa`) **вместе со сценарными ремарками Ren'Py**, участвующими персонажами и релевантными терминами из глоссария. |
| `search_entries` | `query`, `field: original\|current\|staged`, `speaker?`, `regex?`, `limit?` | Поиск по всему проекту (FTS5 / regex) — проверка консистентности терминов и манеры речи персонажей. |
| `get_bible` | `section?: rules\|characters\|glossary\|all` | Чтение Библии перевода. |
| `update_bible_rules` | `rules_md` | Обновление общих правил стиля. |
| `upsert_character` | `tag`, `original_name`, `translated_name`, `gender?`, `speech_style?`, `addressing?`, `notes?` | Создание/обновление карточки персонажа (например, на шаге авто-анализа игры). |
| `upsert_glossary_term` | `source_term`, `target_term`, `case_sensitive?`, `forbidden?`, `notes?` | Добавление/обновление термина в глоссарии. |
| `stage_edits` | `edits: [{ entry_id, proposed_text, expected_rev?, reason? }]` | Запись предложенных правок в `staged_edits` с фиксацией `base_rev` из `last_read_rev` сессии (или `expected_rev`), заменой предыдущей попытки того же `run_id` и немедленным ответом `retr-qa` + статусом конфликтов. |
| `run_qa` | `file_id?`, `scene_label?`, `include_staged?: bool` | Запуск QA-проверки по проекту/файлу/сцене (с учётом `qa_resolutions` и `qa_suppression_rules`). |
| `resolve_qa_issue` | `entry_id`, `qa_code`, `action: ignore\|resolved\|needs_human_review`, `reason` | Точечный резолв/игнор QA-находки для текущей ревизии строки (`Warning` — применяется, `Error` — переводится только в `needs_human_review`, §5.1). |
| `upsert_qa_rule` | `qa_code`, `scope`, `scope_value?`, `pattern_type`, `pattern_value`, `reason`, `enabled?` | Добавление/обновление проектного правила подавления `Warning`-QA (с записью чекпоинта для отката в 1 клик, §5.1). |
| `start_batch_translate` | `scope: { file_ids?, scene_labels? }`, `only_untranslated?: bool`, `driver?`, `profile_id?` | Запускает фоновый возобновляемый `BatchEngine` (через `API Endpoint` или внешний harness), чтобы интерактивный чат-агент не раздувал собственный контекст на тысячах строк. |

### 6.2. Транспорт и реальная изоляция внешних harness'ов
Пустой `cwd` сам по себе не является песочницей — агент с файловыми инструментами технически может обратиться к абсолютным путям. Поэтому изоляция строится в **4 слоя (defense-in-depth)**:
1. **Изоляция протокола (нулевая утечка путей):** MCP-инструменты оперируют только `file_id`, `entry_id` и логическими именами (`script.rpy`, `day1`); абсолютные пути к `<game_root>` и `.retr/` никогда не возвращаются в MCP-ответах.
2. **Жёсткое отключение файловых и shell-инструментов на уровне harness'а:**
   - **ACP (`AcpDriver` — Antigravity, OpenCode):** ReTR как ACP-клиент в `initialize` **не объявляет** capabilities `fs.readTextFile`, `fs.writeTextFile` и `terminal` (и отклоняет любые fs/exec-запросы, если агент попытается их вызвать).
   - **Claude Code:** запуск строго с `--strict-mcp-config --mcp-config <tmp> --disallowedTools Bash,Edit,Write,MultiEdit,NotebookEdit,Read,Glob,Grep` (остаются только инструменты ReTR MCP).
   - **Codex:** запуск в read-only sandbox (`--sandbox read-only` + отключение shell-tools) с пустым рабочим каталогом `.retr/sandbox/`.
   - **pi (`PiRpcDriver`):** запуск с отключением встроенных файловых/shell-инструментов (`--no-tools` + подключение только ReTR MCP / extension-моста) и пустым `cwd`.
3. **OS-уровень (опциональная строгая песочница):** там, где поддерживается ОС (Windows Restricted Token / Job Object, Linux `bwrap` / Landlock, macOS `sandbox-exec`), запуск внешнего CLI-процесса без прав записи в `<game_root>` (запрет записи везде, кроме его собственного temp/cache).
4. **Детект обхода (integrity tripwire):** `retr-project` хранит `disk_sha256` файлов `tl/` и `game/`. Если по завершении хода внешнего агента обнаружено несанкционированное изменение файлов на диске, ReTR немедленно сигнализирует об этом пользователю и предлагает откатить или проинспектировать diff.

**Транспорт MCP:**
- **Локальный HTTP/SSE (Streamable HTTP MCP):** слушает строго `127.0.0.1:<ephemeral_port>` с одноразовым `Authorization: Bearer <session_token>` на сессию.
- **Stdio-мост (`retr --mcp-stdio --endpoint <url> --token <tok>`):** для CLI-harness'ов, ожидающих stdio MCP.

---

## 7. ИИ-подсистема: Единый `API Endpoint` и внешние Harness'ы

### 7.1. Единый `API Endpoint` (вместо разрозненных Gemini / OpenAI-compat / GT)
В настройках — список именованных профилей **`API Endpoints`** (можно добавить сколько угодно: облачных и локальных):

```rust
pub struct ApiEndpoint {
    pub id: String,               // uuid / slug, ключ в keyring: "endpoint:<id>"
    pub name: String,             // напр. "OpenRouter", "Gemini", "Local LM Studio"
    pub protocol: ApiProtocol,    // OpenAiCompat | GeminiNative | Anthropic
    pub base_url: String,         // напр. "http://localhost:1234/v1"
    pub default_model: String,
    pub reasoning: ReasoningMode, // Auto | Off | Low | Medium | High
    pub max_concurrency: u8,      // для BatchEngine (default 2)
    pub request_delay_ms: u64,
}
```

- Пресеты в UI при добавлении эндпоинта: **OpenAI-compatible / Custom**, **OpenRouter**, **Google Gemini**, **Anthropic**, **Ollama / LM Studio (Local)**.
- **Никакого `netmon` по `8.8.8.8:53`:** локальные модели работают без интернета; сетевые ошибки обрабатываются по факту запроса.
- **Исправления в `rpy-ai`:**
  - Gemini: ключ строго в заголовке `x-goog-api-key` (никогда в query string), фильтрация `thought: true` частей.
  - OpenAI-compat: не отправлять 4 вендорных reasoning-поля одновременно — слать только совместимый с профилем формат (либо явный опциональный параметр).
  - Классификация ошибок: убрать `"invalid"` из `AUTH_KEYWORDS`, чтобы HTTP 400 на кривую модель/параметр не превращался в `E_AUTH`.

### 7.2. Единый интерфейс `AgentDriver` (`crates/retr-agent`)

```rust
#[async_trait]
pub trait AgentDriver: Send + Sync {
    fn kind(&self) -> DriverKind;
    async fn start_session(&self, ctx: SessionContext) -> Result<SessionHandle, AgentError>;
    async fn send_turn(
        &self,
        handle: &SessionHandle,
        prompt: String,
        attachments: Vec<EntryRef>, // выделенные пользователем строки/сцены
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<(), AgentError>;
}
```

**Пять драйверов поверх одного UI (стартовый набор — Built-in API + 5 установленных harness'ов):**
1. **`BuiltinApiDriver`:** собственный лёгкий агентский цикл поверх выбранного `API Endpoint` (SSE-стриминг + tool calls в `retr-mcp` + авто-сжатие старой истории). Работает сразу «из коробки».
2. **`AcpDriver` (Agent Client Protocol):** единый стандартный драйвер сразу для **Antigravity (`agy`)**, **OpenCode (`opencode acp`)** и любых других ACP-совместимых harness'ов — передаёт MCP-конфиг ReTR в `session/new` и стримит ND-JSON события прямо в правую панель.
3. **`ClaudeCodeDriver`:** запускает установленный `claude` в headless streaming режиме (`--output-format stream-json --strict-mcp-config --mcp-config <tmp> --disallowedTools ...`) с системным промптом переводчика Ren'Py.
4. **`CodexDriver`:** подключается к установленному пользователем `codex` через официальный `codex app-server` (JSON-RPC сервер для IDE-интеграций) или `codex exec` + стандартную MCP-конфигурацию ReTR.
5. **`PiRpcDriver` (`pi` / `pi-coding-agent`):** запускает официальный встроенный RPC-режим `pi --mode rpc` (структурированный JSON over `stdin`/`stdout`, специально созданный для встраивания `pi` в не-Node приложения) с отключёнными встроенными fs/bash-инструментами и подключённым ReTR MCP.

> В настройках ReTR автоматически детектирует установленные в `PATH` harness'ы (показывает зелёный статус + версию, как в современных IDE) и позволяет переключать активный драйвер прямо в правой панели.

### 7.3. Единый возобновляемый `BatchEngine` (и для `API Endpoint`, и для внешних Harness'ов)
Очередь и чекпоинтинг (`batch_jobs` + `batch_chunks` в SQLite) отделены от транспорта через `trait BatchWorker`, чтобы пользователи подписок (**Claude Code, Codex, Antigravity, OpenCode**) имели такой же удобный, возобновляемый конвейер массового перевода, как и пользователи API:

- **Общая оркестрация (`BatchEngine`):**
  - Разбивает выбранные файлы/сцены на чанки **25–50 реплик** строго в границах `label` и сохраняет план в `batch_chunks`.
  - Для каждого чанка собирает компактный свежий контекст: `style_rules_md` + карточки *только участников сцены* + релевантные термины `glossary` + скользящее окно 5–10 последних переведённых реплик + ремарки Ren'Py + совпадения из `tm_entries`.
  - После каждого чанка прогоняет `retr-qa` и при наличии `Error` делает **до 2 авто-ретраев** только по дефектным строкам с точным текстом QA-ошибки.
  - Пишет результаты в `staged_edits` после каждого чанка. При паузе, отмене, обрыве сети или **исчерпании rate-limit подписки** задача переходит в `paused` / `rate_limited` с сохранённым прогрессом и возобновляется ровно со следующего чанка (можно даже сменить драйвер/модель для оставшихся чанков!).
- **Две реализации `BatchWorker`:**
  1. **`ApiBatchWorker` (`API Endpoint`):** прямые параллельные вызовы LLM со строгим JSON structured output (`[{ "id": 123, "text": "..." }]`) — максимальная скорость и минимальный оверхед на токенах.
  2. **`HarnessBatchWorker` (ACP: Antigravity / OpenCode, Claude Code, Codex, pi):** разделяет **размер чанка перевода** и **жизненный цикл сессии**, чтобы не спавнить сотни процессов на 15k-строчную новеллу. Внутри одной сессии harness последовательно обрабатывает сцену (`label`) или конфигурируемый батч из `chunks_per_session` чанков (по умолчанию 4–6 чанков / ~150–300 реплик — системный промпт и Библия попадают в prompt cache!), а ротация на свежую сессию происходит при переходе к следующей крупной сцене или при достижении порога контекста (оптимальный размер чанка и `chunks_per_session` подбираются эмпирически бенчмарком на Этапе 4). При `rate_limit` от harness'а `batch_job` автоматически ставится на паузу с сохранением прогресса по `batch_chunks`.

### 7.4. Комплаенс и политика официальных интеграций (Anti-Ban / ToS)
ReTR проектируется так, чтобы **минимизировать риски** нарушений условий провайдеров (Google Antigravity / Gemini, Anthropic, OpenAI и др.), однако **не может давать абсолютных гарантий** отсутствия блокировок или неизменности ToS сторонних сервисов — финальная проверка реального поведения harness'ов и их условий проводится перед релизом каждого драйвера, а соблюдение лимитов подписки честно объясняется пользователю в UI.

1. **Строго запрещено в ReTR (hard non-goals):**
   - извлечение, чтение или повторное использование OAuth-токенов / сессионных кук из чужих CLI/IDE-подписок;
   - оборачивание потребительских подписок (Antigravity, Claude Pro/Max, ChatGPT/Codex) в raw-model HTTP proxy для собственного агентского цикла;
   - модификация или патчинг бинарников внешних harness'ов, подмена `User-Agent` / client-id ради обхода ограничений;
   - встраивание чужой авторизации (`Sign in with Claude/Google`) или перепродажа/проксирование подписок.
2. **Жёсткая стена между двумя контурами:**
   - **`API Endpoint`** — **только** официальные API-ключи пользователя (Google AI Studio / Vertex AI, Anthropic Console, OpenAI API, OpenRouter и др.) либо локальные OpenAI-совместимые серверы (Ollama / LM Studio / vLLM).
   - **`External Harness`** — **только** запуск немодифицированного официального бинарника, установленного самим пользователем, через документированный интерфейс интеграции + стандартный MCP-сервер ReTR.
3. **Официальные точки подключения (проверяются по актуальным докам перед реализацией Этапа 4):**
   - **Google Antigravity (`agy`):** немодифицированный рантайм через официальный **ACP (Agent Client Protocol)** или headless CLI (`agy -p`) + MCP; никакого использования OAuth Antigravity вне официального harness'а.
   - **Claude Code (`claude`):** немодифицированный официальный бинарник (или официальный Claude Agent SDK) в headless-режиме + стандартный `--mcp-config`; в UI/документации только фактическое указание совместимости без намёка на партнёрство.
   - **OpenAI Codex (`codex`):** официальный `codex app-server` (JSON-RPC) или `codex exec` + стандартная MCP-конфигурация (`config.toml` / официальные CLI-флаги).
   - **OpenCode (`opencode`):** официальный режим `opencode acp` (ND-JSON ACP over stdio) или `opencode serve` + встроенная поддержка MCP.
   - **pi (`pi`):** официальный режим `pi --mode rpc` (JSON over stdio для встраивания как субпроцесс) + официальная поддержка MCP / расширений (или community `pi-acp`, но нативный `--mode rpc` предпочтительнее как first-party интерфейс).
4. **Обязательная верификация перед релизом драйвера (Этап 4):**
   - проверка актуальных ToS и поддерживаемой версии CLI/протокола на дату релиза;
   - **интеграционный тест реальной изоляции** — живая проверка, что запущенный harness действительно не может прочитать или модифицировать файл за пределами MCP (а не только «изолирован на бумаге»);
   - прозрачное уведомление пользователя при первом подключении harness'а об ограничениях и ответственности за условия его подписки.

---

## 8. Двухрежимный интерфейс в стиле Compact Material 3

Визуальная система — **Muted Compact Material 3** (M3 tonal surface ladder, сдержанные углы `5–7px`, приглушённые тёмные тона без режущего контраста, state-слои без резких 1px-сеток, **компактные десктопные отступы**). Поддерживаются темы **Graphite** (нейтральный тёмный графит, по умолчанию), **Obsidian** (холодный глубокий сланец), **Paper** (светлая) и **System**. Фирменный знак приложения — **Concept D** («стык слоёв» `R`) в расцветке **D6 (Terracotta & Slate)** по умолчанию с возможностью переключения расцветок **D1–D6** в настройках.

### 8.1. Единая кастомная шапка окна (40px, `decorations: false`)
- **Слева:** бренд **ReTR** (выбранная расцветка логотипа D1–D6 + название + индикатор режима `Agent` / `Workbench`).
- **По центру:** активный проект и язык (`DDU-dev · tl/russian`), кликабельный для переключения языка или инфо.
- **Справа:** контекстные кнопки активного режима (`Sync N`, `Lint` в расширенном; кнопка вызова **Floating HUD** с мини-индикатором статуса) + кнопка **Настройки (`⚙`)** + нативные кнопки управления окном (`─  □  ✕`).

### 8.2. Основной режим — Agent Focus (по умолчанию)
Устраняет «пустую таблицу на пол-экрана» при открытии и выносит общение с агентом на первый план:
- **Левая колонка (Проекты и мульти-сессии):** список открытых/недавних игр и модов с прогрессом (`%`), бейджами `+N staged` / `⚠ K QA` и кнопкой `+ Открыть`. Внутри каждого проекта можно создавать **неограниченное число сессий** (`+ Новая сессия`: напр. *«Акт 1»*, *«Сборка Библии»*, *«Вычитка UI»*), переименовывать/архивировать их и раскрывать вложенные **дочерние чаты субагентов и воркеров чанков** (`↳ чанк 4/12 · sleepover`).
- **Центральная область (Чат с агентом и просмотр субагентов):**
  - Стриминговая лента активной сессии с карточками вызовов инструментов (`read_scene`, `stage_edits`, `run_qa`), **интерактивными карточками правок** (`+48 реплик · 0 QA-ошибок` с кнопками `Accept Clean → Draft`, `Открыть в редакторе` и `Откатить`) и кликабельными карточками запущенных субагентов.
  - **Управление историей и восстановление после ошибок:** переименование сессий (двойной клик / `✎`), неблокирующая кнопка **«Повторить ↻»** после ошибки провайдера (повтор последнего сообщения без дублирования, включая после смены эндпоинта/модели), а также **удаление и редактирование своих сообщений** — редактирование стирает будущий чат и перезапускает ответ, а если после сообщения были созданы непринятые `staged_edits`, всплывающее окно предлагает выбрать: отменить их или оставить в буфере.
  - **Инспекция чатов субагентов:** клик по субагенту в дереве проекта, в карточке чата или в **Floating HUD** открывает полный живой транскрипт этого субагента (промпт чанка, tool calls, QA-ретраи и итог) с хлебными крошками возврата к родительской сессии (`← Ночёвка / чанк 4/12`) и кнопками остановки / уточнения.
  - Внизу — M3-композер с выбором драйвера (`API Endpoint` / `Antigravity` / `Claude Code` / `Codex` / `OpenCode` / `pi`) и интерактивным селектором модели с загрузкой актуального списка с API.
- **Плавающий HUD (Popover в правом верхнем углу по клику):**
  - Segmented-переключатель режима UI (**Agent ↔ Workbench**);
  - Быстрые действия: **Открыть папку в Проводнике**, **Библия перевода** (выдвижной drawer/view Правил, Персонажей и Глоссария), **Чекпоинты**;
  - **Телеметрия:** заполненность **контекстного окна**, активные **субагенты / воркеры чанков** (`BatchWorker` + дочерние задачи с паузой/отменой и **кликом для открытия их чата**) и **статус лимитов аккаунта** для внешних harness'ов (строго из официальных событий протокола harness'а + локальный счётчик ReTR, в соответствии с §7.4).

### 8.3. Расширенный режим — ITE Workbench (VSCode-like)
Переключается мгновенно из Floating HUD или хоткеем (`Ctrl+Shift+E`) поверх того же состояния `ProjectDb`:
- **Левая колонка (Навигатор, 4 вкладки):**
  1. *Файлы и сцены:* дерево `tl/<lang>/*.rpy` → раскрывается до `label`, бейджи `+N` (staged) и `⚠ K` (QA).
  2. *Библия:* редакторы Правил стиля, Карточек персонажей и Глоссария + кнопка **«Собрать черновик агентом»**.
  3. *QA:* сгруппированный список всех предупреждений/ошибок по проекту с переходом к строке в 1 клик.
  4. *Fan Prep:* сканер хардкода + обёртка в `_()` + генератор `zz_retr_bootstrap.rpy` (язык и шрифт).
- **Центральная колонка (Рабочая таблица и Review):**
  - Компактная полоса M3 filter chips (`Все | Непереведённые | Черновики (Draft) | Вычитано (Approved) | Правки (Staged) | Конфликты | QA | Закладки`), FTS5-поиск, кнопки **`Accept Clean → Draft`**, `Accept All`, `Reject All`.
  - Виртуализированная таблица с тихими сценарными ремарками (`scene`/`show`/`play`) из `context.json` и inline-чипами токенов `[var]`/`{tag}`: `# | Спикер | Оригинал | Перевод (inline-edit) | Вычитка / QA`.
  - Если у строки есть записи в `staged_edits` — прямо в ячейке рендерится **inline diff** (было / стало + причина от агента + переключатель вариантов `1/N` + бейдж `stale` при конфликте + мини-кнопки `✓ Draft` / `✓✓ Approve` / `✕`), без модалок.
  - **`Ctrl+K`:** по 1..N выделенным строкам открывается компактная строка инструкции прямо над выделением → правка попадает в `staged_edits` как inline diff.
  - Фикс UX из 0.99: черновик активной ячейки хранится в Zustand-сторе (не теряется при скролле), а весь файл загружается без сломанной 5k-пагинации.
- **Правая колонка (сворачиваемая, `Ctrl+L`, в стиле Cursor — Чат / Инспектор):** компактная ресайзибельная версия чата агента с переключателем сессий (`+ Новая сессия`), просмотром дочерних чатов субагентов, чипом контекста `@файл #строка` и вкладкой **Инспектор** (AST-ремарки, метаданные и Translation Memory выбранной строки).

---

## 9. Поэтапный план миграции (от `0.99` к `ReTR v1.0`)

Каждый этап заканчивается собираемым, протестированным приложением (зелёные `cargo test`, `clippy`, `vitest`, `tsc`, `eslint`).

### Этап 0 — Ребрендинг, чистка и критичные фиксы (~3–4 дня) ✅
- Зафиксировать текущее состояние тегом `v0.99.0`, перейти на ветку `feat/retr-v1`, удалить `legacy/`.
- Ребрендинг `rpyEdit` → `ReTR` (`Cargo.toml`, `tauri.conf.json`, `package.json`, sidecar `retr-unrpyc`, i18n, заголовки).
- Удалить Google Translate (`gtranslate.rs`, `commands/translate.rs`, `TranslateDialog`) и блокирующий `netmon.rs`.
- Закрыть критичные баги из аудита `0.99`:
  1. Порядок `RPA → RPYC` в `prepare.rs` + батчевый запуск sidecar + `CREATE_NO_WINDOW` на Windows.
  2. Ключ Gemini в `x-goog-api-key`, пропуск `thought: true`, фикс `E_AUTH` (`"invalid"`), чистая передача reasoning-параметров.
  3. Закавыченные спикеры (`"???" "..."`), `\%`-экранирование, `python hide:`, именованные `menu`, `elif` в `rpy-core`.

**Критерий приёмки:** `ReTR` собирается и проходит все тесты; Google Translate полностью выпилен; регрессионные тесты на все критичные баги зелёные.

---

### Этап 1 — `tl`-генератор, проектная SQLite-БД и QA-линтер (~1.5–2 недели) ✅
- `sidecar/unrpyc`: реализовать `--generate-tl <lang>` (алгоритм `tl_id` из `renpy/translation/` + golden-тесты против вывода настоящего Ren'Py на реальных модах + совместимость с Ren'Py 8.3/8.4) и `--extract-context` (`context.json` с ремарками и `Character`).
- Изолированная распаковка `.rpa` в `.retr/cache/` вместо мусора в `game/`.
- Создать `crates/retr-project` (SQLite WAL + FTS5, миграции схемы §4, импорт `tl` + `context.json`, двухслойный Merge `entries` / `staged_edits`, `checkpoints`, `bible_revisions`, `tm_entries`, lossless `export_tl`).
- Создать `crates/retr-qa` со всеми правилами §5 и unit-тестами.

**Критерий приёмки:** открытие реального мода с `.rpa`/`.rpyc` генерирует валидный `game/tl/russian/`, заполняет `.retr/project.db`, прогоняет QA и умеет `stage → merge → rollback → export_tl` со 100% roundtrip.

---

### Этап 2 — Двухрежимный Compact Material 3 UI + Review/Merge IPC (~1.5–2 недели) ✅
- Новые IPC-команды `src-tauri` поверх `retr-project` и `retr-qa` (проекты, файлы/сцены, выборка/FTS5-поиск, ручная правка, `stage`/`accept`/`reject`/`approve`/`rollback`, Библия, `export_tl`, открытие папки в Проводнике).
- Пересборка фронтенда на системе токенов **Compact Material 3** (§8):
  - Единая шапка (бренд слева, проект по центру, режимные кнопки + настройки справа);
  - **Основной режим (Agent Focus):** список проектов слева, центральная лента с карточками проекта/правок/чекпоинтов (готовая принять живой чат на Этапе 3), **Floating HUD** в правом верхнем углу (переключатель режимов, Проводник, Библия, контекстное окно, субагенты/чанки, лимиты);
  - **Расширенный режим (Workbench):** навигатор файлов и сцен (`+N` / `⚠ K`), редактор Библии, панель QA, виртуализированная таблица с ремарками, inline-чипами тегов, **inline diff (✓ / ✕)**, сохранным черновиком при скролле и полосой **`Accept Clean → Draft` / `Accept All` / `Reject All` / `Sync`**.
  - Интеграционные тесты IPC на Tauri `MockRuntime` + vitest для новых сторов.

**Критерий приёмки:** полный ручной цикл «добавить/открыть проект → сгенерировать `tl` → переключиться между Agent Mode и Workbench через Floating HUD → заполнить Библию → просмотреть/смерджить staged-правки → откатить чекпоинт → синхронизировать в `tl/`» работает без единой модалки.

---

### Этап 3 — Единый `API Endpoint`, `ReTR MCP Server`, встроенный Агент и `BatchEngine` (~2 недели) ✅
- Рефакторинг `rpy-ai` в единый **`API Endpoint`** (профили OpenAI-compat, Gemini, Anthropic, Local + SSE-стриминг + tool calling + экран настроек эндпоинтов).
- Расширить `retr-qa` и `retr-project`: таблицы `qa_resolutions` и `qa_suppression_rules` (§5.1 — резолв/игнор с привязкой к `rev`, проектные правила исключений с чекпоинтами и защитой критичных `Error` от молчаливого скрытия агентом), а также `chat_sessions` / `chat_messages` (мульти-сессии внутри каждого проекта и полные транскрипты субагентов/воркеров чанков).
- Создать `crates/retr-mcp` (13 инструментов §6 + локальный Streamable HTTP + stdio-мост).
- Создать `crates/retr-agent`: `BuiltinApiDriver` + `BatchEngine` (чанки по сценам, авто-QA ретраи, пауза/возобновление, чекпоинты, запись транскрипта каждого воркера как дочерней `chat_session`).
- Agent Focus, Floating HUD и правая панель Workbench: мульти-сессии (`+ Новая сессия`, инлайн-переименование `✎`), живой просмотр чатов субагентов, стриминговый чат с карточками вызовов инструментов, интерактивный выбор и живая загрузка моделей в Настройках и композере, неблокирующий повтор при ошибке API (`Повторить ↻`), редактирование и удаление сообщений пользователя с всплывающим окном судьбы непринятых `staged_edits`, кнопка авто-сбора Библии, управление батчем, **inline `Ctrl+K`**, UI-действия для QA-правил.
- Строгий санитайзер JSON Schema под protobuf-валидатор Google Gemini (`sanitize_gemini_schema`), сохранение `thoughtSignature` и группировка множественных `functionResponse`/`tool_result` + контрактный тест на все 13 MCP-инструментов.

**Критерий приёмки:** в ReTR можно подключить любой OpenAI-compat/Gemini/Anthropic/локальный endpoint, попросить агента в чате проанализировать игру в Библию, перевести сцену или запустить батч по файлу — правки появляются как inline diff с QA-статусом и мерджатся одной кнопкой.

---

### Этап 4 — Внешние Harness'ы (Чат + Батч), Ren'Py SDK и Fan/Mod Prep (~2 недели)
- **Стартовая пятёрка внешних CLI/ACP harness'ов в `crates/retr-agent` поверх `retr-mcp` с 4-слойной изоляцией (§6.2) и проверкой официальных протоколов (§7.4):** ✅
  - `AcpDriver` (**Antigravity** `agy acp --stdio --sandbox` + **OpenCode** `opencode acp` + любые ACP-совместимые с перехватом `session/request_permission` и блокировкой `fs/*` / `terminal/*` в строгом режиме);
  - `ClaudeCodeDriver` (**Claude Code** `claude -p --output-format stream-json --strict-mcp-config --tools ""` + `--effort` + `--resume`);
  - `CodexDriver` (**OpenAI Codex** `codex exec --json --sandbox read-only` + inline MCP HTTP config + `model_reasoning_effort` + `resume`);
  - `PiRpcDriver` (**pi** `pi -p --mode json --no-builtin-tools --no-context-files` + `.pi/mcp.json` + `--thinking` + `--session-id`);
  - **`BatchEngine v2` (файловые воркеры вместо 1 чата на 35 строк):** ✅
    - пул параллельных долгоживущих воркеров (**1 воркер = 1 файл** с переиспользованием при *Пауза → Продолжить*);
    - два режима (`BatchMode`): **Потоковый конвейер (`pipeline`)** с горячим KV-кэшем (статичный `System` + Библия на файл, мульти-ходовая история пачками ~70 строк, скользящее окно с учётом `pending_staged`, мягкий сброс контекста на ~55%) и **Автономный агент на файл (`autonomous_agent`)** поверх ReTR MCP (по умолчанию для внешних CLI);
    - **бесплатный TM pre-fill** (100%-совпадения из памяти переводов, прошедшие QA, проставляются до вызова LLM);
    - сгруппированные сворачиваемые карточки **«Батч-задачи»** в сайдбаре (с файловыми воркерами внутри) и поповер настройки запуска батча;
  - **Автодетект, структурированные каталоги моделей и динамические уровни размышлений:** ✅
    - автодетект установленных CLI в `PATH` (включая разворачивание npm `.cmd`-шимов `pi.cmd → node.exe + cli.js` на Windows), настройка пути/аргументов/строгой изоляции во вкладке «Внешние Harness'ы»;
    - структурированный `HarnessModelInfo` и расширенный `Reasoning` (`auto | off | minimal | low | medium | high | xhigh | max | ultra`): реальные `supported_reasoning_levels` / `effort_levels` и контекстные окна для Codex / Claude Code / `pi`, схлопывание дубликатов `agy` по `model_id_override`, приглушённые недоступные по тарифу модели Claude Code с бейджами (`Pro`, `Pro, Max, or Ultra`);
    - MCP-аннотации инструментов (`readOnlyHint` / `destructiveHint: false` / `openWorldHint: false`) и `approval_policy="never"` для `codex exec` при сохранённом `--sandbox read-only`;
  - **Живой `FloatingHud` и лимиты аккаунтов (`retr_harness_quotas`):** ✅
    - контекстное окно в HUD динамически подстраивается под реальный `context_limit` выбранной модели (плюс точный `last_token_usage` и `model_context_window` из локального rollout-лога Codex);
    - нижняя карточка HUD отражает реально активный CLI Harness или API Endpoint;
    - блок **«Лимиты аккаунтов»** без чтения секретов: 5ч/7д лимиты и план Codex из локального rollout-лога, `agy usage --json` (`command.data.groups[].buckets[]` с обратным отсчётом до `reset_time`) для Antigravity, перехват `rate_limit_event` и локальная статистика для Claude Code.
- Полноценная интеграция с **Ren'Py SDK / рантаймом игры** (§3.3): `▶ Run Game` на целевом языке, `Jump to Label`, `Hot Reload` при `Sync to tl/`, запуск штатного `renpy lint` с выводом в панель QA, Tier-2 генерация `tl`.
- Реализовать вкладку **Fan/Mod Prep**: сканер непереводимого хардкода, безопасная обёртка в `_()` через `rpy-core` с бэкапом, генератор `zz_retr_bootstrap.rpy` (активация языка + кириллические шрифты).
- **Улучшения агентского рантайма, кэша промптов и контекста:** ✅
  - Передавать `style_rules_md` Библии перевода внутри `read_scene` (в дополнение к персонажам и глоссарию), чтобы правила стиля автоматически попадали в контекст именно тех агентов/шагов, которые реально читают реплики для перевода, и не ломали статический системный промпт;
  - Повысить потолок `MAX_TOOL_TURNS` до **200** (или без лимита в настройках — чтобы не ограничивать сильные модели на глубоких задачах) + детектор зацикливания (doom-loop на идентичных повторных вызовах) и явное уведомление при остановке;
  - Реальный `context_limit` моделей: парсить `inputTokenLimit` (Google Gemini) и `context_length` (OpenRouter / OpenAI-compat) из API списка моделей + ручное поле в настройках эндпоинта (для Ollama / LM Studio) вместо заглушки `200k`;
  - **Защита Prompt Cache (KV-кэша провайдеров):** префикс запроса (`system_prompt`, детерминированный порядок `tools` и все предыдущие сообщения / `ToolResult`) остаётся **строго неизменным (append-only)** на протяжении всей сессии и tool-loop; добавлена поддержка `cache_control: ephemeral` для Anthropic и отображение `cache_read` токенов в телеметрии;
  - **Суммаризация контекста (`/compact` + настраиваемая авто-компакция):** сжатие старой части переписки происходит **только в момент общей суммаризации** (между ходами, без ломки кэша), с отдельной настройкой **порога автоактивации** (50–95% или выкл.) и сохранением полной видимой истории в UI с разделителем *«Контекст сжат»*.
- **UI-полировка, редизайн окна чата, настроек и чекпоинтов:** ✅
  - Увеличен базовый масштаб и отступы интерфейса + переключатель плотности (`Обычный / Компактный`);
  - Переделано окно чата: чистая центрированная лента (без нагромождения карточек сверху, с компактной верхней полосой статуса), поддержка **Markdown + безопасного HTML** (DOMPurify), **хронологические плашки действий агента между ответами**, **всплывающее меню слэш-команд при вводе `/`**, а также **адаптивная привязка композера** (в пустом чате выровнен по центру вместе с приветствием, в начатом — привязан к низу окна);
  - **Единый селектор модели, эндпоинта и уровня размышлений:** замена стандартных `<select>` на одну кнопку с всплывающей 3-колоночной мини-панелью (слева — эндпоинты, по центру — модели с поиском и размером контекста, справа — уровень размышлений `Авто / Выкл / Низкий / Средний / Высокий`) с полным пробросом `reasoning` в `OpenAI-compat` (`reasoning_effort`), `Gemini 2.5/3` (`thinkingBudget`/`thinkingLevel`) и `Anthropic` (`thinking.budget_tokens`);
  - **Переработка панели настроек:** полноценное окно с левыми вкладками (*API Endpoints*, *Агент и контекст*, *Оформление*, *Проект и Ren'Py*, *Внешние Harness'ы*);
  - **Переработка системы чекпоинтов:** группировка изменений Библии/QA-правил в **1 чекпоинт на ход агента (`run_id`)** с общим откатом, убран блок чекпоинтов из ленты чата.
- **UX чата, блоки рассуждения и делегирование субагентам:** ✅
  - Добавлены **кнопка копирования ответа модели** под каждым ответом ассистента и отображение **времени ответа** (длительности генерации + метки времени и модели);
  - **Отображение блоков рассуждения (`thinking` / `reasoning`):** стриминг и сохранение в таймлайне ответа reasoning-блоков от всех 3 протоколов (`thought` + `includeThoughts` в Gemini, `thinking_delta` в Anthropic, `reasoning` / `reasoning_content` / `reasoning_details` в OpenAI-compat / OpenRouter);
  - **Сворачивание промежуточных шагов в одну раскрывающуюся строчку:** все блоки рассуждения, плашки вызовов инструментов и промежуточные текстовые реплики между вызовами сворачиваются в единую компактную выпадающую строку над финальным ответом (напр. *«Рассуждение · 3 действия ▸»*), оставляя чистый финальный ответ на виду;
  - **Субагенты (`spawn_subagent`, 14-й MCP-инструмент) и маршрутизация моделей:** запуск изолированных субагентов в дочерних сессиях (`kind = "subagent"`) с безопасными слотами *«Быстрая модель» (`fast`)* и *«Сильная модель» (`strong`)* в Настройках для `spawn_subagent` и `start_batch_translate` + опциональный флаг `subagent_allow_model_override` (выключен по умолчанию для защиты от случайных трат).
- **Асинхронные фоновые субагенты и параллельное исполнение инструментов:** ✅
  - Агент может запускать **сколько угодно субагентов параллельно в фоне** (`spawn_subagent` с `background: true` по умолчанию + `subagent_status`, 15-й MCP-инструмент) без блокировки родительского чата, с параллельным выполнением множественных вызовов инструментов в одном ходе (`JoinSet` с детерминированным порядком для KV-кэша), индивидуальной остановкой каждого субагента из сайдбара/шапки и тост-уведомлением по завершении.
- **Исправленные баги UI (`.batch-popover` и токены предупреждений):** ✅
  - `.batch-popover` использует непрозрачный токен `var(--s-cont)` и `var(--hud-shadow)`;
  - 3-кнопочный переключатель режимов `Авто / Конвейер / Агент` использует 3-колоночную сетку `.m3-segmented.cols-3`;
  - `.batch-pop-warn` и `.mini-bar > span.warn` переведены с несуществующего `var(--warn)` на `var(--warning)` / `var(--warning-cont)`.
- **Кросс-харнессное делегирование субагентов и батча (`API ↔ CLI ↔ другой CLI`):** ✅
  - В `spawn_harness_chat_turn` и `spawn_chat_turn` подключён единый маршрутизатор `resolve_routed_target` и общие триггеры `build_subagent_trigger` / `build_batch_trigger`: внешние CLI-харнессы (Codex, Claude Code, Antigravity, OpenCode, `pi`) запускают ReTR-субагентов, отображаемых в сайдбаре и HUD (с индивидуальной отменой и `spawn_blocking` в `McpHttpServer` для синхронных вызовов);
  - `ModelSlot` (`fast` / `strong` в `settings.rs` и `SettingsDrawer.tsx`) и MCP-инструменты `spawn_subagent` / `start_batch_translate` поддерживают `harness_id` наравне с `endpoint_id` (с защитой через `subagent_allow_model_override` и 4-слойной изоляцией).
- **Управление фоновыми субагентами из MCP и мелкие UX-правки (`v1.0.0`, TODO):**
  - [ ] Добавить 16-й MCP-инструмент `cancel_subagent(session_id)` (с защитой — разрешено отменять только дочерние сессии `kind == "subagent"`), чтобы основной агент мог сам останавливать лишних или зависших фоновых субагентов через отмену их `CancellationToken` и обновление статуса в БД/UI;
  - [ ] **Стабильный порядок проектов в сайдбаре:** при переключении между уже добавленными проектами в списке не перемещать активный проект наверх (сохранять порядок списка `recent_projects` неизменным, обновляя только метаданные/время без перестановки; новые проекты добавлять в конец или начало без скачков при клике).
- **Доработки внешних харнессов и лимитов аккаунтов (`v1.0.0`, TODO):**
  - [ ] **OpenCode и `pi` → раздел «Экспериментальные»:** убрать `OpenCode` и `pi` из мастера первого запуска (`OnboardingWizard.tsx`), а в Настройках (`SettingsDrawer.tsx`) перенести их в отдельную секцию / группу с пометкой «Экспериментальные» (поскольку пока не прошли полноценное боевое тестирование).
  - [ ] **Живые лимиты Codex и Claude Code без ожидания первого хода в чате:**
    - Codex: получать актуальные лимиты аккаунта сразу после авторизации (через `codex app-server` / официальный RPC до создания rollout-файла), а не только после начала чата;
    - Claude Code: проверить официальный способ получения квот/лимитов аккаунта до первого хода (если CLI отдаёт данные без хода — показывать сразу; если нет — корректно и понятно отображать состояние).
  - [ ] **Разделение отображения лимитов (панель vs отдельное окно):**
    - в правой панели (`FloatingHud`) отображать **только лимиты текущего выбранного харнеса** (без списка всех остальных аккаунтов);
    - вынести сводку **лимитов всех подключённых аккаунтов в отдельное окно (модалку)** по отдельной кнопке.
- **Переработка подключения внешних харнессов, полная изоляция аккаунтов и мастер первоначальной настройки (`v1.0.0`):** ✅
  - Свободный CRUD экземпляров (`HarnessKind` + `HarnessProfile` с пользовательским именем подключения `name`): добавлять и удалять сколько угодно подключений (включая несколько аккаунтов одного CLI); если программа не установлена на ПК — подключение остаётся в списке как нерабочее (`✕ Не установлен`) и оживает, когда бинарник появляется в `PATH` или указан вручную;
  - **Полная изоляция профилей от системных CLI:** каждый экземпляр в ReTR всегда работает в своей изолированной папке `<app_config>/harness-profiles/<id>/` (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `ANTIGRAVITY_APP_DATA_DIR`, `XDG_* + --standalone` для OpenCode, `PI_CODING_AGENT_DIR + --agent-dir/--session-dir` для `pi`), не влияя на обычную работу CLI вне программы;
  - **Встроенный вход/выход и статус аккаунтов:** официальные команды `login`/`logout`/`status` в изолированной директории каждого профиля (`retr_harness_auth_*` + события `harness://auth-event`), стриминг статуса/URL с отменой, раздельные модели и полоски квот по каждому аккаунту в HUD;
  - **Мастер первоначальной настройки (`OnboardingWizard.tsx`):** экран при первом запуске (`onboarding_completed: false`) с выбором/именованием/входом в харнессы и API Endpoints + dev-кнопка (`import.meta.env.DEV`) для ручного открытия мастера;
  - **Отображение модели субагента в `ModelPickerPopover`:** при просмотре дочерней сессии (`subagent` / `batch_worker`) в селекторе модели отображается фактический провайдер и модель этого субагента.
- **Система обновлений (`tauri-plugin-updater` v2) и план релиза `ReTR v1.0.0` (TODO):**
  - [x] **Ветвление (`main` + `dev`):** ветка `feat/retr-v1` переименована в постоянную `dev` для всей текущей разработки; `main` остаётся чистой релизной веткой (только `--no-ff` merge-коммиты из `dev` и теги `v*`); `.github/workflows/ci.yml` прогоняет CI на `[main, dev]`.
  - [ ] **Репозиторий и брендинг перед тегом `v1.0.0`:** переименовать GitHub-репозиторий `SDV284/rpyedit` → `SDV284/ReTR`, обновить `plugins.updater.endpoints`, `bundle.homepage` в `src-tauri/tauri.conf.json` и `repository` в `Cargo.toml`; оформить GitHub `description`, `topics` и новый `README.md` (с пометкой про чистую установку относительно `rpyEdit v0.99.0`); убедиться, что `test-rpy/` и `gpt/` исключены через `.gitignore`.
  - [ ] **Релизный конвейер (1 публичный канал Stable, 3 платформы: Windows + Linux + macOS Apple Silicon):**
    - скрипт `scripts/bump-version` для синхронного поднятия версии в `Cargo.toml`, `src-tauri/tauri.conf.json`, `frontend/package.json`;
    - вести `CHANGELOG.md` и автоматически подставлять секцию текущей версии в `releaseBody` в `.github/workflows/release.yml` (чтобы и GitHub Release, и `latest.json` содержали список изменений);
    - перед мерджем `dev` → `main` (`--no-ff`) прогнать полный `cargo test --workspace` (включая интеграционные тесты `src-tauri/tests/commands.rs`) и зелёный `ci.yml`; публикация через `Draft Release` (можно предварительно обкатать `v1.0.0-rc.1`).
  - [ ] **Апгрейд UX автообновления (`frontend/src/updates.ts` + `SettingsDrawer.tsx`):**
    - ненавязчивый бейдж **`↑ vX.Y.Z`** в тайтлбаре/HUD после тихой проверки при старте (вместо принудительной модалки);
    - окно обновления с отображением Changelog (`update.body`), кнопкой **«Пропустить эту версию»** (`skipped_update_version`) и живым прогресс-баром скачивания (`Started` / `Progress` / `Finished`);
    - защита перед `downloadAndInstall()` + `relaunch()`: предупреждение/пауза, если запущен `BatchEngine` или стримится агент/субагент;
    - вернуть тумблер **«Проверять обновления при запуске»** (`check_updates_on_start`) в `SettingsDrawer.tsx`.
- Полировка, документация (`README.md`), релизные сборки Win/Linux/macOS → **`ReTR v1.0.0`**.

---

### После релиза — `ReTR v1.1.0`+ (перенесено после `v1.0.0`)
- [ ] Полноценная интеграция с **Ren'Py SDK / рантаймом игры** (§3.3): `▶ Run Game` на целевом языке, `Jump to Label`, `Hot Reload` при `Sync to tl/`, запуск штатного `renpy lint` с выводом в панель QA, Tier-2 генерация `tl`.
- [ ] Вкладка **Fan/Mod Prep**: сканер непереводимого хардкода, безопасная обёртка в `_()` через `rpy-core` с бэкапом, генератор `zz_retr_bootstrap.rpy` (активация языка + кириллические шрифты).

**Критерий приёмки:** к ReTR можно подключить внешний harness (Claude Code / Codex / Antigravity / OpenCode), и он безопасно переводит сцены (как в чате, так и возобновляемым батчем) строго через ReTR MCP без доступа к файлам игры; работают `Run Game`, `Jump to Label` и `renpy lint`; для «пиратского» мода без `tl` работает полный цикл Prep → Translate → Bootstrap → запуск игры на русском.
