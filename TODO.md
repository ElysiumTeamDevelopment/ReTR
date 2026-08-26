# TODO.md — задачи разработки rpyEdit

Статусы: `[ ]` — не начато · `[~]` — в работе · `[x]` — готово · `[!]` — заблокировано.
Приоритеты: **P0** — критично для фазы, **P1** — важно, **P2** — желательно.
Definition of Done: код + тесты + clippy/eslint чистые (см. PLAN.md §6).
Заметки сессий (детали реализации, решения, подводные камни) — в `DETAILS.md`.

---

## Фаза 0 — Каркас (M0)

- [x] P0 Создать cargo workspace (`crates/rpy-core`, `crates/rpy-rpa`, `crates/rpy-ai`, `src-tauri`)
- [x] P0 Инициализировать Tauri v2 в `src-tauri` (привязан к workspace)
- [x] P0 Фронтенд-шаблон Vite + React 18 + TypeScript (strict) в `frontend/`
- [x] P0 Скрипты npm: `dev`, `build`, `preview`, `test`, `lint`, `typecheck`
- [x] P0 `rust-toolchain.toml`, `.gitignore`, `.editorconfig`
- [x] P1 rustfmt.toml + clippy-конфиг (deny warnings в CI)
- [x] P1 ESLint + Prettier конфиги
- [x] P1 CI GitHub Actions: fmt/clippy/test + eslint/tsc/vitest, матрица win/ubuntu/macos
- [x] P1 Тестовая команда `ping` через IPC (проверка связки фронт↔Rust)
- [x] P2 Pre-commit хуки (fmt, lint)
- [x] P2 Каркас `tracing` + файл-лог в app log dir

**Milestone M0**: `tauri dev` открывает окно; CI зелёный.

---

## Фаза 1 — rpy-core (M1)

### Лексер/модель
- [x] P0 `model.rs`: Mode, ItemKind, Span, ContextInfo, Item, OriginalRef, Document, Eol
- [x] P0 `lexer.rs`: indent, первое слово, сканер строковых литералов с escapes (`\"`, `\\`, `\n`, `\t`)
- [x] P0 `lexer.rs`: детект triple-quoted multiline-литералов (пометка uneditable-блока)
- [x] P0 `lexer.rs`: позиция комментария, обход `#` внутри строк
- [x] P0 `error.rs`: ParseError/EscapeError/EditError

### Маркеры и режимы
- [x] P0 `marker.rs`: strip/inject `# rpyedit-breakpoint` (совместимость с legacy 1:1)
- [x] P0 `mode.rs`: detect_mode (screen → direct; translate без screen → translate; default direct)

### Парсер
- [x] P0 `parser.rs`: стек контекстов по отступам (Global/Label/Screen/Python/Translate/TranslateStrings/Menu/Image/Transform/Style/Define)
- [x] P0 Извлечение Dialogue (attrs, tag-attribute, keyword-set фильтр)
- [x] P0 Извлечение Narration (фильтр style-property/keyword-set, как legacy)
- [x] P0 Извлечение Choice в Menu
- [x] P0 Извлечение ScreenTextProperty / ScreenButton / ScreenLabel / ScreenTextStatement (вкл. `_("...")`)
- [x] P0 Извлечение Variable: `$ var = "..."`, `define/default var = "..."`
- [x] P0 Извлечение TranslateNew + матчинг пар old/new
- [x] P0 OriginalRef из комментариев `# char "text"` / `# "text"` в translate-блоках
- [x] P0 Span для каждого Item (позиция текста без кавычек; флаг `_()`)
- [x] P1 ContextInfo заполнение (label/screen/translate lang+id)
- [x] P1 Пустые строки: правило `allow_empty_strings`
- [x] P2 Стабильные ItemId (u64-счётчик документа)

### Реконструкция и правки
- [x] P0 `reconstruct.rs`: escape (`\` → `\\`, `"` → `\"`), unescape — фикстуры на оба
- [x] P0 `apply_edit`: замена span в строке; суффикс за кавычкой не трогается
- [x] P0 Валидация: запрет перевода строки в однострочных видах; предупреждение при изменении набора `[...]`
- [x] P0 `edit.rs`: `parse_single_line` (замена legacy `parse_line`) + валидация kind
- [x] P0 `edit.rs`: insert_line (сдвиг line_idx Item и markers), delete_line (зеркально)

### Поиск
- [x] P0 `search.rs`: find_next (literal, case on/off, циклический)
- [x] P0 `search.rs`: regex-режим (валидация паттерна, ошибка наружу)
- [x] P1 `search.rs`: replace_one / replace_all через apply_edit

### Тесты
- [x] P0 Фикстуры 1–12 по ARCH.md §8.1
- [x] P0 Roundtrip-тесты на всех фикстурах (serialize(parse(f)) == f)
- [x] P0 Тесты на каждый ItemKind (текст, span, правка)
- [x] P0 Тесты escaped/triple-quote/CRLF/BOM/multiline
- [x] P0 Тесты translate-пар (old/new, комментарии-оригиналы, пропуск несовместимых типов)
- [x] P0 Тесты insert/delete с пересчётом индексов и маркеров
- [x] P1 Тесты search/replace
- [ ] P2 proptest: случайные правки не ломают roundtrip остальных строк

**Milestone M1**: `cargo test -p rpy-core` зелёный; roundtrip 100%; покрытие ≥80%.

---

## Фаза 2 — MVP-паритет (M2)

### Бэкенд (src-tauri)
- [x] P0 `error.rs`: AppError + коды (ARCH §5), serde-представление
- [x] P0 `session.rs`: DocId, хранение Document, порядок вкладок, active
- [x] P0 Команды: doc_open (mode_hint, detected_mode), doc_close, doc_get
- [x] P0 Команды: doc_save / doc_save_as / doc_save_all (атомарная запись, EOL/BOM)
- [x] P0 Команды: doc_edit_item (+warnings), doc_revert_items, doc_revert_all
- [x] P0 Команды: doc_toggle_marker, doc_clear_markers, doc_next_marker
- [x] P0 Команды: doc_search_next, doc_replace, doc_replace_all
- [x] P1 Команды: doc_insert_line, doc_delete_line
- [x] P1 `undo.rs`: операции, глубина 200, группировка EditText; doc_undo/doc_redo
- [x] P1 `settings.rs`: схема Settings (schema_version 2), load/save, события не нужны (pull-модель)
- [x] P2 Миграция legacy `~/.rpyedit/settings.json` (не-ключевые поля, best effort)
- [x] P1 Интеграционные тесты команд (mock-рантайм Tauri)
- [x] P1 CLI/аргумент запуска: открыть файл при старте (deep-link/args)

### Фронтенд
- [x] P0 `api/types.ts`: зеркало IPC-типов; `api/ipc.ts`: обёртки invoke (+`api/events.ts`)
- [x] P0 Store: session (вкладки, активный doc, снапшоты items) — `store/session.ts`
- [x] P0 Store: settings (загрузка/сохранение/патч) — `store/settings.ts` (+`store/ui.ts`: тосты, диалоги, поиск, фокус)
- [x] P0 AppShell: ActivityBar + левая панель + основная область + StatusBar
- [x] P0 TabBar: открытие/закрытие/переключение; индикатор `*` (событие app://doc_meta)
- [x] P0 ItemsTable: TanStack Virtual; колонки #, Type, Tag, Original (hidden в direct), Editable, Mod, Marker
- [x] P0 Inline-редактирование ячейки Editable → doc_edit_item; подсветка modified/marker
- [x] P0 Диалог ModeSelect (method=manual, detected по умолчанию)
- [x] P0 SearchPanel: Find / Replace / Replace All, regex-чекбокс; подсветка найденного ряда
- [x] P0 ToolsBar: Revert, Revert All, Marker, Next Marker, Clear Markers, Add, Delete (direct)
- [x] P0 Диалог InsertLine (примеры, валидация на бэкенде), Confirm-диалог универсальный
- [x] P0 Подтверждение закрытия вкладки (Save/Discard/Cancel) и выхода (Save All/Exit/Cancel)
- [x] P0 StatusBar: Project/File*/Mode/Items/Selected/Line/Character/Type/[MARKER|MODIFIED]
- [x] P1 Хоткеи: Ctrl+O/S/Shift+S/W/Q/Up/Down, F2, F3, Ctrl+Z/Shift+Z
- [x] P1 Менюбар (File/Edit/Navigation/Tools/Settings/View/Help)
- [x] P1 Настройки UI: mode method, default langs, use_detected_target_lang, auto_prepare (без ИИ-полей до Фазы 4)
- [x] P1 Welcome-поведение: первый запуск — выбор mode_selection_method (как legacy)
- [x] P2 Пагинация items >5000 строк
- [x] P2 Тосты ошибок вместо alert

### Прочее
- [x] P0 Открытие файлов из дерева/диалога (мультивыбор, дедупликация уже открытых)
- [~] P0 Ручная проверка на 2–3 реальных .rpy из игр (авто-раундтрип 27 файлов из
  `test-rpy/` покрыт тестом `real_game_files_open_and_roundtrip`; остался визуальный прогон в GUI)
- [x] P1 vitest: store-логика, ipc-маппинги

**Milestone M2**: полный сценарий редактирования работает; файл без правок сохраняется байт-в-байт.

---

## Фаза 3 — Проект и декомпиляция (M3)

### rpy-rpa
- [x] P0 `pickle_subset.rs`: интерпретатор подмножества pickle v2 (dict/tuple/int/bytes/str
  + memo/list/build; неподдерживаемый opcode → `UnsupportedHeader`). По реальному
  архиву исправлены opcode'ы: `BINUNICODE='X'` (0x58, u32-длина), `UNICODE='V'`,
  `BINUNICODE8=0x8D`; добавлены EMPTY_LIST/APPEND
- [x] P0 `header.rs`: RPA-2.0 / RPA-3.0 заголовки, offset из magic, XOR-key;
  магия 3.1/3.2/3.3 принимается с семантикой 3.0. Индекс RPA-3.x — список
  сегментов `[(offset,length,prefix),...]` (проверено на реальных архивах)
- [x] P0 `extract.rs`: извлечение в папку архива; skip существующих; force-режим;
  защита от выхода путей за пределы архива (`..`, абсолютные, `:`); многосегментные
  записи (конкатенация `prefix + [offset..offset+len]`)
- [x] P0 Маркер `.extracted_by_rpyedit` (совместимость с legacy 1:1)
- [x] P0 Тесты: генератор синтетических RPA2/RPA3 (`testutil`) + извлечение;
  генератор пишет индекс RPA3 в реальном формате (список сегментов)
- [x] P1 Поддержка prefix-записей RPA-3.x: проверено на реальном моде
  (`test-rpy/testmod`, RPA-3.0, ключ 0x42424242): индекс читается, 55+866 файлов
  извлекаются, 22 извлечённых совпадают байт-в-байт со свободными копиями. Для
  3.2/3.3 образцов нет — если prefix окажется XOR'нутым, расширить `header.rs`

### Sidecar unrpyc
- [x] P0 `sidecar/unrpyc/rpyedit_unrpyc.py`: раннер с `--json` протоколом (строки stdout);
  протокол проверен локально (file not found / bad header / traceback в `out`)
- [x] P0 Перенос `unrpyc_lib` из legacy (v2.0.2) без изменений (`sidecar/unrpyc/unrpyc_lib`)
- [x] P0 PyInstaller .spec (`sidecar/build/rpyedit-unrpyc.spec`) + `build.ps1`/`build.sh`:
  локальная сборка win доведена до конца (детект Python в build.ps1 чинит Store-заглушку
  `python` и PS5.1-stderr), бинарник проверен на валидном .rpyc: `--json --clobber`
  даёт `{"status":"ok"}` + рядом появляется корректный `.rpy`
- [x] P0 CI: job `sidecar` (win/linux/macos) в `ci.yml`, артефакты `sidecar-<os>`;
  добавлен smoke-шаг — декомпиляция синтетического `.rpyc` собранным бинарником
- [x] P0 `tauri.conf.json`: `externalBin`; capability не потребовалась — запуск идёт
  из Rust-бэкенда (`tokio::process`), webview процесса не видит; `build.rs` создаёт
  текстовую заглушку бинарника, чтобы dev/CI-сборки не падали без PyInstaller

### src-tauri
- [x] P0 `sidecar.rs`: запуск на файл, таймаут 60 с, парсинг JSON-строк, kill_on_drop
  при отмене/таймауте; резолв бинарника (env `RPYEDIT_UNRPYC_BIN` → exe dir →
  `src-tauri/sidecar/`); стаб-заглушка распознаётся и считается «недоступен»
- [x] P0 `jobs.rs`: JobId + CancellationToken (tokio-util), события `job://progress`,
  `job://finished`
- [x] P0 `prepare.rs`: оркестрация RPA (последовательно) + RPYC (параллельно min(cpus,4),
  таймауты 60 с/файл и 15 мин/проект), PrepReport; ядро без Tauri-рантайма (тестируемо)
- [x] P0 Команда project_open (флаг `game/` → подтверждение на фронте, авто-подготовка
  по настройке `auto_prepare_project`)
- [x] P0 Команда project_prepare (force), сборка PrepReport (RPA+RPYC counts/details ≤100)
- [x] P0 Диалог PrepareReportDialog (summary + детали ≤10, статусы доступности инструментов)
- [x] P1 Команда project_tree (ленивое раскрытие, только папки + `*.rpy`, скрытые и
  `__pycache__` пропускаются)
- [x] P1 ProjectPanel UI: дерево, активация файла → открытие с mode-логикой;
  прогресс-бар подготовки; кнопки Open Folder / Prepare; пункт меню File → Open Project…

### Тесты
- [x] P0 Тесты rpy-rpa roundtrip (создать архив → распаковать → сравнить; skip/force/marker)
- [x] P1 Интеграционные тесты project_open/project_prepare/project_tree на синтетической
  папке (rpa из генератора + rpyc-заглушки; фоновый job под mock-рантаймом) — итого
  в src-tauri 25 lib + 21 интеграционных
- [x] P1 Генератор валидного .rpyc (`sidecar/build/make_sample_rpyc.py`) + фикстура
  `src-tauri/tests/fixtures/sample.rpyc`; 2 теста декомпиляции реальным sidecar'ом
  (lib `prepare.rs` + интеграционный) — авто-скип, если бинарник не собран
- [x] P0 Тесты на реальном материале (`test-rpy/testmod`, мод RoseBonds, Ren'Py 7):
  rpy-rpa `tests/real_mod.rs` (4 теста: индекс RPA-3.0, извлечение 55 записей,
  золотое байт-сравнение 22 файлов, архив 260 МБ/866 записей); src-tauri —
  полный пайплайн `project_prepare` (RPA-3.0 + декомпиляция 22 реальных .rpyc)
  и roundtrip декомпилированных .rpy через rpy-core (байт-в-байт). Авто-скип без
  фикстур/sidecar

**Milestone M3**: реальная игра с .rpa/.rpyc открывается, .rpy появляются, отчёт корректен.
*(Подтверждено автотестами на реальном моде: .rpa извлекается, .rpyc декомпилируются,
.rpy открываются и сохраняются байт-в-байт; визуальный прогон GUI — см. DETAILS.md.)*

---

## Переименование и линии версий (решение сессии)

- [x] P0 Имя продукта **rpyEdit** (display + идентификаторы): productName/заголовки,
  `package.json` (`rpyedit`, `rpyedit-frontend`), repository Cargo.toml, описание
  `rpy-app`, лог `rpyedit.log`, тестовые temp-префиксы. Не тронуты: legacy-маркеры
  (`# rpyedit-breakpoint`, `.extracted_by_rpyedit`), `~/.rpyedit`, sidecar-имена,
  identifier `com.rpyedit.app`
- [x] P0 Деление версий зафиксировано в PLAN/ARCH/TODO: **0.99** — первый релиз
  (минимальный ИИ/МТ), **1.X** — «глубокий» перевод (Фаза 6)

---

## Фаза 4 — ИИ и перевод, scope 0.99 (M4)

Фаза разбита на два этапа: **4.1 — бэкенд** (rpy-ai + src-tauri, без UI) и
**4.2 — фронтенд** (диалоги/панели поверх готовых команд). Этап 4.2 начинается
после зелёного `cargo test --workspace` по этапу 4.1.

### Этап 4.1 — Бэкенд (rpy-ai + src-tauri) ✅

#### rpy-ai
- [x] P0 `provider.rs`: trait AiProvider { list_models, refine } + AiError (Auth/Network/RateLimit/ModelNotFound/Blocked/Other)
- [x] P0 `provider.rs`: trait TranslateProvider { translate, languages }
- [x] P0 `sanitize.rs`: очистка ответа (кавычки/```/пробелы), validate_vars (`[...]`)
- [x] P0 `gemini.rs`: REST v1beta list models (generateContent-фильтр) + generateContent, safety BLOCK_NONE, ретраи×3, backoff; reasoning через thinkingConfig.thinkingBudget
- [x] P0 `openai_compat.rs`: base_url + key, /v1/chat/completions, list /v1/models; reasoning — best-effort поля (reasoning_effort/reasoning/thinking/enable_thinking)
- [x] P0 `http.rs`: общий HTTP-клиент с браузерным User-Agent (Google gtx / Cloudflare без него блокируют); детект HTML-страниц в ошибках
- [x] P0 `provider.rs`: enum Reasoning (Auto/Off/Low/Medium/High) + параметр refine
- [x] P0 `prompt.rs`: промпты translate/direct, system/user-разнос (порт legacy: контекст ±N, char tag, правила тегов/переменных, ONLY output)
- [x] P0 `gtranslate.rs`: REST translate_a/single (client=gtx); ретраи; статическая таблица языков (ru/en-имена)
- [x] P0 `batch.rs`: batch Google Translate — sequential с delay, cancel-токен, отчёт (success/errors/warnings/details); batch AI-перевод через LLM — Фаза 6
- [x] P1 `netmon.rs`: фоновый монитор сети TTL 30 с, событие app://net_status
- [x] P0 Удалён `ollama.rs` (провайдер Ollama исключён из scope 0.99)
- [x] P0 Тесты: sanitize, validate_vars, prompt-сборка, классификация ошибок, reasoning/chat-body/http (без сети)
- [ ] P2 wiremock-тесты HTTP-слоя провайдеров

#### src-tauri
- [x] P0 Команды ai_providers, ai_list_models (кэш 5 мин), ai_refine (+reasoning)
- [x] P0 Команды translate_languages, translate_text, translate_batch (+job), translate_batch_cancel
- [x] P0 Настройки провайдеров: default_provider/model/reasoning, openai_base_url (schema_version 3; ollama_url удалён)
- [x] P0 `apikey_set/status/delete` через keyring; маска `...abcd` в статусе; никогда не логировать
- [x] P0 События job://item_updated → точечное обновление таблицы фронтом
- [x] P1 Интеграционные тесты ai/translate-команд (mock-рантайм Tauri)

**Критерий этапа 4.1**: `cargo test --workspace` зелёный; все команды ARCH §5.4
зарегистрированы; ключи только в keyring; batch-перевод работает job'ом с отменой.
*(Выполнено: 59 тестов rpy-ai + 35 lib + 30 интеграционных rpy-app; fmt/clippy -D warnings чистые.
Ручная проверка провайдеров с реальными ключами — вместе с этапом 4.2.)*

### Этап 4.2 — Фронтенд ✅

- [x] P0 ApiKeyDialog (провайдер, ключ, show/hide, удаление с подтверждением)
- [x] P0 SettingsDialog: секция AI (провайдер, endpoint, модель, кнопка API Keys…)
- [x] P0 TopBar: выбор Target/Source языка (статическая таблица), провайдер, модель (кэш list), режим reasoning (persist)
- [x] P0 AIEditDialog: Original/Current/Instruction/Suggestion/Apply (+предупреждение переменных)
- [x] P0 TranslateDialog: source/target отображение, Translate, Apply (+переменные)
- [x] P0 BatchProgressDialog: прогресс, Cancel, итоговый отчёт (details ≤10) — batch GT
- [x] P1 Кнопки AI/GTranslate/Batch активны только при выполненных предусловиях (ключ/сеть/выбор)
- [x] P1 Тосты/статусы ошибок по кодам AppError (`[код] сообщение` + подсказки-причины в tooltip)
- [x] P1 vitest: job-store, ai-store, диалоговая логика (+vars, +ipc-маппинги) — 71 тест

#### Фиксы по итогам диагностики (GT 429 / void.ai 403)
- [x] P0 Rate-limit backoff: `Retry-After` в `AiError::RateLimit`, паузы повторов
      при 429 ×10 (потолок 60 с) в `with_retries`; `classify_response_error` с
      заголовками во всех HTTP-обработчиках (детали — DETAILS.md)
- [x] P0 Пустое тело HTTP-ошибки → сообщение «HTTP <код> (empty response)»
      (вместо голого кода `[E_AUTH]` в тосте)
- [x] P0 Provider-aware выбор модели: `ensureValidModel` в `store/ai.ts` — при
      отсутствии `default_model` в списке провайдера авто-выбор первой доступной
      с сохранением в настройки (фикс 403 void.ai с дефолтной gemini-моделью)
- [x] P0 Отдельный HTTP-клиент `api_client()` с нейтральным UA `rpyEdit/0.99`
      для OpenAI-compat: Cloudflare void.ai отвечает JS-challenge 403 на
      «браузерный» UA без JS; gemini/gtranslate — на браузерном UA (детали — DETAILS.md)
- [!] P0 GTranslate 429: подтверждён IP-блок Гугла (429 на любой UA даже вне
      приложения) — кодом не лечится; ждать снятия блока или сменить сеть/VPN
- [x] P0 Таймаут HTTP-запроса 120 с (`http::REQUEST_TIMEOUT`): зависшие запросы
      void.ai держали диалог бесконечно без ошибки; теперь E_NETWORK + повторы
      (зонды: одинаковые запросы то ~1 с, то виснут — нестабильность сервера)

#### Ручные проверки (после этапа 4.2)
- [x] P0 Ручной прогон: refine на Gemini и OpenAI-compat (void.ai) — проверен
      вживую (список моделей, reasoning auto/off); GT single/batch — заработал
      через VPN (429 был чисто IP-блоком Гугла, см. фиксы диагностики)

**Milestone M4 (scope 0.99)**: AI refine на обоих провайдерах (Gemini/OpenAI-compat)
и Google Translate (single+batch) работают end-to-end; ключи в keychain; batch
отменяется; UI не блокируется.
*(Закрыто: бэкенд+фронтенд выполнены и покрыты тестами; проверено вживую:
refine на Gemini и OpenAI-compat (включая фиксы UA/таймаутов/provider-aware
модели) и GT single/batch через VPN — 429 оказался чисто IP-блоком Гугла,
код исправен.)*

---

## Фаза 5 — Полировка и релиз 0.99 (M5)

- [x] P0 i18n: i18next (v25) + react-i18next, вынесены все строки UI (ru/en словари
  `frontend/src/i18n/`), `ui_language` в SettingsDialog («системный» → ru-локали ОС → ru,
  иначе en); имена языков GT показываются из `name_ru`/`name_en` по языку интерфейса
- [x] P0 Темы: CSS variables dark/light/system (`[data-theme]`, палитра dark — legacy);
  селектор в настройках, «system» следит за схемой ОС
- [x] P0 Tauri updater: tauri-plugin-updater (+process/opener), endpoint GitHub releases,
  сгенерирован ключ подписи (публичный в `tauri.conf.json`, приватный —
  `%TEMP%\opencode\rpyedit-updater.key`, перенести в секреты репо), проверка при старте
  по настройке `check_updates_on_start` + пункт меню «Проверить обновления…»
- [x] P0 Бандлы: метаданные (publisher/homepage/license/category/short+longDescription),
  NSIS (English+Russian, выбор языка), версия 0.99.0; CI-джоб `release.yml` на тег
  (tauri-action, матрица win/ubuntu/macos, sidecar перед сборкой, черновик релиза)
- [x] ~~P1 Playwright e2e~~ — решение сессии: не нужно (сценарии покрыты vitest 76 +
  интеграционные тесты Rust 31; нативного WebDriver-моста для Playwright нет)
- [x] P1 README пользовательский (установка/использование/хоткеи) + CONTRIBUTING
  (процесс, релиз, секреты updater); скриншоты — вместе с GUI-прогоном
- [x] P1 About-диалог: версия/имя из `app_about`, лог- и конфиг-папки, статус unrpyc,
  репозиторий (открывается через plugin-opener), лицензия
- [ ] P1 Регрессия на 2–3 реальных проектах Ren'Py (разные движки/версии) — ручной
  GUI-прогон (авто-раундтрип 27 файлов + пайплайн на реальном моде покрыт тестами)
- [ ] P2 Авто-сохранение геометрии окна (уже в settings) — проверить на всех ОС
  (код единый; проверить при ручных прогонах win/linux/macos)
- [x] P2 Локальный crash-лог: opt-in настройка `crash_reports` (схема v4), panic-hook
  пишет `crash-<ts>.log` в app log dir (без сети)
- [x] P0 Тег `v0.99.0` и релиз **опубликован**: секреты `UPDATER_PRIVATE_KEY`
  в репозитории, release.yml собрал все бандлы (NSIS/MSI/deb/rpm/AppImage/dmg)
  + подписи `.sig` + `latest.json`; updater-эндпоинт проверен анонимно.
  Репозиторий открыт (история переписана без `test-rpy/`). Детали и фиксы
  сборки — DETAILS.md

- [ ] P2 Вернуть ссылку на репозиторий в AboutDialog (убрана, когда репо был
  приватным; теперь публичный) — решение сессии: сделать позже

**Milestone M5**: installable-бандлы, updater, релиз 0.99 опубликован.
*(Код Фазы 5 завершён и покрыт тестами; e2e исключён решением сессии. Релиз
v0.99.0 опубликован: бандлы, подписи, latest.json, публичный репозиторий.
Осталось: визуальный GUI-прогон (включая регрессию на реальных проектах) —
ручная проверка установленного приложения.)*

---

## Фаза 6 — линия 1.X: «глубокий» перевод (M6)

### rpy-ai / src-tauri
- [ ] P0 Batch AI-перевод файла/проекта через LLM: команды `translate_ai_batch`/
  cancel, контекст ±`context_lines`, правила `{тегов}`/`[переменных]`, sequential
  с delay, точечные `job://item_updated`
- [ ] P0 Отчёт batch AI-перевода (success/errors/warnings/details ≤100)
- [ ] P1 Глоссарии персонажей/терминов: хранение (проект/глобально), подстановка
  в промпты, постпроверка результата
- [ ] P1 Память переводов: база сегментов «оригинал → перевод», переиспользование,
  консистентность (одинаковый оригинал → одинаковый перевод)

### Фронтенд
- [ ] P1 Диалог/прогресс batch AI-перевода; панели глоссариев и памяти переводов

**Milestone M6**: batch AI-перевод файла работает с глоссариями и памятью переводов;
релиз линии 1.X (`v1.0.0`+). TMX/PO и diff-view — бэклог (PLAN.md §8).

---

## Сквозные задачи (постоянно)

- [ ] P0 Каждый PR: CI зелёный (fmt/clippy/test/eslint/tsc/vitest)
- [ ] P0 Обновлять статусы в этом файле по мере выполнения
- [ ] P1 Пополнять фикстуры при обнаружении новых конструкций Ren'Py
- [ ] P1 Держать таблицу «уроки legacy» (PLAN.md §2) закрытой: ревью на регрессию каждого пункта
- [ ] P2 Benchmark rpy-core на файле 20k строк (цель: парс < 300 мс)
