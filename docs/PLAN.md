# PLAN.md — План разработки rpyEdit (Rust + Tauri)

Полная перепись legacy-проекта RpyEdit (Python/PyQt6, редактор скриптов Ren'Py с ИИ)
на стеке **Rust (Tauri v2) + React/TypeScript**. Продукт получает новое имя —
**rpyEdit** (без «2», регистр фиксирован: строчная `r`, заглавная `E`).

Связанные документы:
- `ARCH.md` — архитектура, модели данных, спецификация IPC.
- `TODO.md` — операционный чек-лист задач.
- `DETAILS.md` — заметки сессий (детали реализации, решения, подводные камни).
- `legacy/` — исходники старого проекта (референс для паритета функций).

**Репозиторий:** <https://github.com/SDV284/rpyedit> — публичный, основная ветка
`main`, стиль коммитов — Conventional Commits (§6). Старая Python-версия редактора:
<https://github.com/SDV284/rpyedit-legacy> (переименована из `rpyedit`; каталог
`legacy/` в этом репозитории — копия её исходников как референс для паритета).

**Имя продукта и идентификаторы:**
- Display-имя везде (UI, бандлы, документация) — `rpyEdit`.
- Внутренние идентификаторы — `rpyedit`: package.json, Cargo-репозиторий,
  имя лог-файла (`rpyedit.log`), keyring-сервис.
- **Не изменяются** (совместимость с legacy 1:1): маркер `# rpyedit-breakpoint`,
  маркер `.extracted_by_rpyedit`, путь миграции `~/.rpyedit/`, sidecar-бинарник
  `rpyedit-unrpyc` и env `RPYEDIT_UNRPYC_BIN`, identifier `com.rpyedit.app`.

**Линии версий:**
- **0.99** — первый публичный релиз: фазы 0–3 (редактор, проект, декомпиляция)
   + минимальный ИИ/машинный перевод (фаза 4): Google Translate одиночный и batch;
   AI refine через Gemini / OpenAI-совместимые; выбор режима reasoning; ключи в keyring.
   Тег `v0.99.0`.
- **1.X** — «глубокий» перевод (фаза 6): batch AI-перевод файла/проекта через LLM,
  глоссарии персонажей/терминов, память переводов и консистентность.
  TMX/PO-обмен и diff-view — будущий бэклог (§8).

---

## 1. Цель проекта

Десктопное приложение для редактирования скриптов Ren'Py (`.rpy`):

1. Портирование функциональности legacy без переноса её багов.
2. Надёжный lossless-парсер Ren'Py с roundtrip-гарантией (файл не портится при сохранении).
3. Всю тяжёлую работу (сеть, парсинг, декомпиляция) выполнять асинхронно в Rust-бэкенде.
4. ИИ-помощь (scope 0.99): refine текста через Gemini / OpenAI-совместимые API
   (с выбором режима reasoning); Google Translate для быстрого перевода
   (одиночного и пакетного).

### 1.1. Не-цели (0.99)

- Полноценный IDE-редактор кода Ren'Py с подсветкой/автодополнением.
- Редактирование Python-блоков, ATL, стилей, image/transform.
- Переупаковка `.rpa` обратно (только распаковка).
- Мобильные платформы.
- Пакетный AI-перевод файла/проекта, глоссарии, память переводов — линия 1.X (фаза 6).

---

## 2. Уроки legacy: что НЕ повторяем

Задокументированные дефекты старого проекта — каждый закрыт решением в новой архитектуре:

| # | Дефект legacy | Где | Решение в v2 |
|---|---|---|---|
| 1 | `parser.parse_line()` не существует → вставка строк падает | `gui_action_handler.py:634` | В `rpy-core` единый API `parse_single_line()`, покрытый тестами |
| 2 | Batch-worker создаётся и стартует дважды → двойной перевод | `gui_action_handler.py:410–478` | Один job-менеджер в Rust, job_id, идемпотентный запуск |
| 3 | Двойная проверка `[переменных]` в worker → дубль warnings | `gui_action_handler.py:147–176` | Одна функция валидации `validate_vars()` в `rpy-ai` |
| 4 | `context_data` вместо `current_context_data` → NameError | `rpyedit_parser.py:331` | Строгая типизация Rust, `cargo clippy -D warnings` |
| 5 | `startswith('')` — мёртвая проверка очистки ответа ИИ | `rpyedit_ai.py:568` | Явный парсинг/очистка ответа в `rpy-ai::sanitize` |
| 6 | `parent.google_languages` вместо `SUPPORTED_LANGUAGES` | `rpyedit_gui_dialog.py:293` | Состояние в Rust, фронт получает данные через команды |
| 7 | `DIRECT_MODE_EDITABLE_TYPES` не совпадает с типами парсера | `rpyedit_config.py:55` | Один enum `ItemKind` — единственный источник истины |
| 8 | Экранирование только `"` (не `\`) → порча `\"` при сохранении | `rpyedit_parser.py:464` | Корректный escape/unescape + roundtrip-тесты |
| 9 | Сетевые вызовы и `time.sleep` в UI-потоке | `rpyedit_ai.py`, диалоги | Всё сетевое — async tokio-задачи; UI не блокируется |
| 10 | Socket-проверка интернета на каждое обновление UI | `rpyedit_gui.py:1143` | Кэш статуса сети (TTL), событие при изменении |
| 11 | unrpyc через runpy-хаки (sys.argv/stdout/chdir) | `project_utils.py:163–214` | Отдельный sidecar-процесс, протокол stdout JSON |
| 12 | API-ключ в открытом JSON | `~/.rpyedit/settings.json` | OS keychain через `keyring`; в JSON — только метаданные |
| 13 | Состояние вкладок по индексам, постоянные rebuild'ы `tab_data` | `gui_tab_manager.py` | Документы владеют `DocId` в Rust; вкладки — проекция |
| 14 | Нет undo/redo, нет тестов, print-логирование | везде | Undo-стек, тест-сьют на фикстурах, `tracing` |
| 15 | Regex-парсер не понимает triple-quoted и многострочные строки | `rpyedit_parser.py` | Токенайзер строк; multiline-блоки помечаются uneditable |

---

## 3. Технологический стек

| Слой | Технологии |
|---|---|
| Ядро | Rust 1.80+, edition 2021, cargo workspace |
| Десктоп-оболочка | Tauri v2 (`tauri`, `tauri-plugin-dialog`, `tauri-plugin-fs` при необходимости, `tauri-plugin-updater` в Фазе 5) |
| Async | `tokio` |
| Сеть | `reqwest` (rustls), `serde`, `serde_json` |
| Ключи | `keyring` |
| Логирование | `tracing` + `tracing-subscriber` (+ файл-лог в app data dir) |
| Ошибки | `thiserror` в крейтах, единый `AppError` на границе IPC |
| Тесты Rust | `cargo test`, фикстуры `.rpy`, опционально `proptest` |
| Фронтенд | React 18, TypeScript (strict), Vite, zustand, TanStack Virtual, i18next, CSS variables |
| Тесты фронта | vitest + @testing-library/react (e2e исключён решением сессии) |
| Sidecar | unrpyc (Python), упаковка PyInstaller, `externalBin` Tauri |
| CI | GitHub Actions: fmt, clippy, test, eslint, tsc, vitest, сборка бандлов (win/linux/macos) |

---

## 4. Вехи и фазы

Оценка в рабочих днях (1 разработчик). Порядок фаз фиксированный; внутри фазы задачи
можно параллелить. Каждая фаза заканчивается **milestone** с критериями приёмки.

### M0 — Каркас (Фаза 0, ~1 день)
- Cargo workspace, Tauri v2 + Vite/React/TS шаблон запускаются (`tauri dev`).
- Линтеры, pre-commit, CI-скелет.

Критерий: пустое окно открывается; `cargo test` и `npm run test` проходят; CI зелёный.

### M1 — Ядро парсинга (Фаза 1, ~4–5 дней)
- `rpy-core` полностью: лексер, парсер, модель, режимы, маркеры, реконструкция, поиск.
- Тест-сьют на фикстурах, roundtrip 100%.

Критерий: `cargo test -p rpy-core` зелёный; roundtrip на всех фикстурах;
вставка/удаление строк покрыты тестами.

### M2 — MVP-паритет редактирования (Фаза 2, ~6–8 дней)
- IPC документов, сессии, undo/redo, настройки; полный фронт редактирования.

Критерий: сценарий «открыть .rpy → править → поиск/замена → маркеры → undo →
сохранить» работает на всех фикстурах без потери данных; файл байт-в-байт идентичен
исходнику, если правок не было.

### M3 — Проект и декомпиляция (Фаза 3, ~4–5 дней)
- Панель проекта, нативная распаковка RPA, sidecar unrpyc, отчёт подготовки.

Критерий: открытие папки игры с `.rpa`/`.rpyc` приводит к появлению `.rpy` и дерева;
отчёт processed/skipped/errors совпадает по смыслу с legacy.

### M4 — ИИ и перевод 0.99 (Фаза 4, ~5–7 дней)
- AI refine через обоих провайдеров (Gemini / OpenAI-compat) с выбором режима
  reasoning, Google Translate (одиночный + batch) — минимальный scope первого релиза.
- Фаза разбита на два этапа: **4.1 — бэкенд** (rpy-ai + src-tauri, без UI) и
  **4.2 — фронтенд** (диалоги/панели поверх готовых команд).

Критерий этапа 4.1: `cargo test --workspace` зелёный; команды ARCH §5.4 работают;
ключи в keyring; GT batch — job с отменой и точечными событиями.
Критерий этапа 4.2: AI-диалог работает с обоими провайдерами (Gemini / OpenAI-compat);
GT batch с прогрессом и отменой; ошибки сети/авторизации дают понятные сообщения;
нет блокировок UI.

### M5 — Релиз 0.99 (Фаза 5, ~4–5 дней)
- i18n, темы, хоткеи-полировка, автообновление, документация, релиз.
- e2e-тесты исключены решением сессии (Playwright не управляет Tauri-окном
  нативно; сценарии покрыты vitest + интеграционными тестами Rust).

Критерий: installable-бандлы Win/MSI (+ Linux deb/AppImage, macOS dmg),
updater-канал, тег `v0.99.0`.

### M6 — «Глубокий» перевод (Фаза 6, линия 1.X)
- Batch AI-перевод файла/проекта через LLM, глоссарии персонажей/терминов,
  память переводов и консистентность.

Критерий: batch AI-перевод файла с прогрессом/отменой; глоссарии влияют на промпты;
повторные сегменты переиспользуются; релиз линии 1.X (`v1.0.0`+).

Суммарно: ~24–31 рабочий день до релиза 0.99 (фаза 6 / 1.X оценивается отдельно).

---

## 5. Детальное содержание фаз

### Фаза 0 — Каркас
1. Репозиторий: структура по `ARCH.md` §2; `.gitignore`; `rust-toolchain.toml`.
2. `cargo new` крейтов workspace; `tauri init` в `src-tauri` внутри workspace.
3. Фронт: Vite + React + TS; скрипты `dev/build/preview/test/lint/typecheck`.
4. Линтеры: `rustfmt`, `clippy` (deny warnings в CI), `eslint` + `prettier`.
5. CI: матрица ОС; шаги fmt/clippy/test/eslint/tsc/vitest.
6. HelloWorld-команда `ping` через IPC для проверки связки.

### Фаза 1 — rpy-core
1. Лексер (`lexer.rs`): сканер строк с escapes (`\" \\ \n \t`), поддержка `'''/"""`
   (multiline-флаг), позиция комментария `#`, маркер в конце строки.
2. Контексты (`parser.rs`): стек по отступам; блоки: label, screen, python (skip),
   translate / translate strings, menu, image/transform/style (skip), define/default.
3. Извлечение Item со span'ом текста для каждого редактируемого типа (см. ARCH §3.2).
4. Mode detection: `screen`-определения → direct; `translate`-блоки без screen → translate.
5. Маркеры: strip/inject `# rpyedit-breakpoint`, совместимость 1:1 с legacy.
6. Реконструкция (`reconstruct.rs`): замена span'а + корректный escape; fallback —
   покомпонентная сборка для вставляемых строк.
7. `parse_single_line()` для вставки (замена несуществующей `parse_line` legacy).
8. Поиск/замена: literal (case sensitivity on/off) + regex (`regex` crate),
   только по редактируемому тексту Item.
9. Insert/Delete: пересчёт line_idx последующих Item и маркеров (портировать логику
   legacy, но с тестами).
10. Фикстуры: минимум 12 файлов (см. ARCH §8.1); roundtrip-тесты; тесты на каждый
    ItemKind; тесты multiline/triple-quote/escaped-quotes; тесты translate-пар.

### Фаза 2 — MVP-паритет
Бэкенд (`src-tauri`):
1. `session.rs`: `HashMap<DocId, Document>`, порядок вкладок, активный документ.
2. Команды IPC по спецификации ARCH §5 (группа `doc_*`, `session_*`, `settings_*`).
3. `undo.rs`: стек команд на документ (EditText, Revert, Insert, Delete, ToggleMarker,
   ClearMarkers, Replace, ReplaceAll), лимит глубины 200.
4. Сохранение: атомарная запись (tmp + rename), детект EOL (LF/CRLF) и BOM, UTF-8.
5. `settings.rs`: схема ARCH §7.1, миграция из legacy `~/.rpyedit/settings.json`
   (опционально, best-effort).
6. Валидация при правке: баланс `[...]` интерполяций, предупреждения во фрод.

Фронтенд:
7. IPC-слой (`api/`): типизированные обёртки `invoke`, слушатели событий.
8. Сторы zustand: session, settings, ui, jobs.
9. AppShell: ActivityBar + левая панель (Search на MVP) + основная область.
10. Tabs: открытие/закрытие (с подтверждением Save/Discard/Cancel), индикатор `*`.
11. ItemsTable: TanStack Virtual; колонки #, Type, Tag, Original (скрыта в direct),
    Editable (inline-edit), Mod, Marker; стили modified/marker.
12. SearchPanel: Find/Replace/Replace All, regex-чекбокс, циклический поиск.
13. Диалоги: ModeSelect (при method=manual), InsertLine, Confirm (универсальный).
14. ToolsBar: AI/GT-кнопки заглушены до Фазы 4; Revert/Revert All/Marker/Next Marker/
    Clear Markers/Add/Delete — рабочие.
15. StatusBar: Project/File/Mode/Items/Selected/Type/флаги (порт legacy).
16. Хоткеи: Ctrl+O, Ctrl+S, Ctrl+Shift+S, Ctrl+W, Ctrl+Q, Ctrl+Up/Down, F2, F3,
    Ctrl+Z/Ctrl+Shift+Z.
17. Меню (File/Edit/Navigation/Tools/Settings/View/Help) — нативное меню Tauri
    или UI-менюбар (решение в Фазе 2, рекомендация: UI-менюбар для единообразия).
18. Подтверждение выхода с несохранёнными; сохранение геометрии окна.

### Фаза 3 — Проект и декомпиляция
1. `rpy-rpa`: чтение заголовка RPA2/RPA3 (zlib + подмножество pickle: dict/tuple/
   int/bytes/str), извлечение записей с prefix-склейкой; маркеры `.extracted_by_rpyedit`.
2. Тесты rpy-rpa на синтетических архивах (генератор в тестах).
3. Sidecar: скрипт-обёртка unrpyc CLI (JSON на stdout: статус/файл/ошибка);
   PyInstaller-спека; CI-артефакты; `externalBin` + разрешение в capabilities.
4. `sidecar.rs`: запуск, таймаут на файл и на проект, парсинг JSON-строк, kill при отмене.
5. `project_open`: проверка папки `game` (вопрос, если нет), подготовка (если включена
   настройка), событие прогресса `job://prepare`.
6. Отчёт подготовки: диалог с summary (RPA/RPYC processed/skipped/errors, детали ≤10).
7. ProjectPanel: ленивое дерево (fs-команда `project_tree`), фильтр `*.rpy`,
   активация файла → та же логика открытия, что в Фазе 2.

### Фаза 4 — ИИ и перевод (scope 0.99)

Фаза разбита на два этапа: 4.1 — бэкенд, 4.2 — фронтенд.

#### Этап 4.1 — Бэкенд (rpy-ai + src-tauri)
1. `rpy-ai::provider`: trait'ы `AiProvider`, `TranslateProvider`; ошибки с классификацией
   (Auth/Network/RateLimit/ModelNotFound/Blocked/Other) — портировать ключевые слова
   legacy в типизированные коды. Общий HTTP-клиент с браузерным User-Agent (без него
   Google gtx и Cloudflare-эндпоинты отвечают страницами блокировки) и детект
   HTML-страниц в ошибках.
2. GeminiProvider: REST `generativelanguage.googleapis.com` (list models, generateContent),
   safety settings BLOCK_NONE, ретраи (3 попытки, backoff), rate-limit delay из настроек;
   reasoning через `generationConfig.thinkingConfig.thinkingBudget`.
3. OpenAiCompatProvider: base_url + api_key (для OpenAI-совместимых серверов);
   reasoning — best-effort поля `reasoning_effort`/`reasoning`/`thinking`/`enable_thinking`.
4. Prompt builder: system/user-разнос (роль+правила в system, данные в user); порт
   промптов legacy (translate/direct варианты, контекст ±N строк, character tag,
   правила сохранения `{тегов}` и `[переменных]`, «ONLY output text»).
5. `rpy-ai::provider::Reasoning`: enum Auto/Off/Low/Medium/High, параметр `ai_refine`.
6. GoogleTranslateProvider: REST-эндпоинт `translate.googleapis.com/translate_a/single`
   (client=gtx); список языков — статическая таблица (не сетевой вызов при старте!).
7. Batch-движок **Google Translate** (`translate_batch`): job_id, cancel-токен,
   прогресс-события, последовательные запросы с задержкой `batch_delay_ms`,
   отчёт (success/errors/warnings). Batch AI-перевод через LLM — не здесь (фаза 6).
8. Команды IPC: `ai_providers`, `ai_list_models` (кэш 5 мин), `ai_refine`,
   `translate_languages`, `translate_text`, `translate_batch` (+cancel),
   `apikey_set/status/delete` (keyring); событие `job://item_updated`.
9. Настройки провайдеров: default_provider/model/reasoning, openai_base_url.
10. Статус сети: фоновый монитор (TTL 30 c), событие `app://net-status`.
11. Тесты: sanitize/validate_vars/prompt/классификация ошибок; интеграционные
    тесты команд (mock-рантайм Tauri).

#### Этап 4.2 — Фронтенд
12. `ai_refine` команда + AIEditDialog (Original / Current / Instruction / Suggestion /
    Apply с проверкой переменных).
13. `translate_text` + GoogleTranslateDialog.
14. Настройки провайдеров: UI-экран (провайдер, endpoint, модель, ключ — только в keyring),
    ApiKeyDialog.
15. TopBar: выбор языков (статическая таблица), модели (кэш `ai_list_models`) и режима
    reasoning (persist в `default_reasoning`).
16. BatchProgressDialog: прогресс, Cancel, итоговый отчёт batch GT.

Scope 0.99: оба LLM-провайдера (Gemini, OpenAI-compat) нужны к первому релизу;
batch — только Google Translate. «Глубокий» перевод (batch AI, глоссарии, память
переводов) — фаза 6.

### Фаза 5 — Полировка и релиз
1. i18n: вынести все строки (ru/en); язык из настройки/ОС.
2. Темы: dark/light/system на CSS variables; палитра близка к legacy dark.
3. Tauri updater: канал, подпись, проверка при старте (опция в настройках).
4. Бандлы: NSIS+MSI (Windows), deb/AppImage (Linux), dmg/app (macOS); иконки, метаданные.
5. Документация: README (пользовательский), CONTRIBUTING, скриншоты.
6. Ручное регрессионное тестирование на реальных проектах Ren'Py (2–3 игры).
7. Тег `v0.99.0`, публикация первого релиза.
(e2e-сценарии исключены решением сессии — см. M5.)

### Фаза 6 — «Глубокий» перевод (линия 1.X)
1. Batch AI-перевод файла/проекта через LLM-провайдера фазы 4: новые команды
   (`translate_ai_batch` + отмена), контекст ±`context_lines`, правила сохранения
   `{тегов}` и `[переменных]`, последовательные запросы с задержкой, прогресс и
   точечные `job://item_updated`, отчёт (success/errors/warnings).
2. Глоссарии: имена персонажей, термины, стиль обращения — хранение (проект/глобально),
   подстановка в промпты, постпроверка результата.
3. Память переводов: база сегментов «оригинал → перевод», переиспользование совпадений,
   консистентность (одинаковый оригинал — одинаковый перевод).
4. UI: прогресс batch AI-перевода, панели глоссариев и памяти переводов.

---

## 6. Процесс разработки

- **Ветки**: `main` (защищена, CI зелёный) + feature-ветки `feat/<area>-<short>`,
  фиксы `fix/<issue>`.
- **Коммиты**: Conventional Commits (`feat(core): ...`, `fix(ai): ...`).
- **Definition of Done для задачи**: код + тесты (где применимо) + clippy/eslint чистые
  + запись в `TODO.md` отмечена.
- **Версионирование**: SemVer; первый публичный релиз — `0.99.0`; линия `1.X` —
  «глубокий» перевод (фаза 6).
- **Трекинг**: `TODO.md` — единственный источник; статусы `[ ]`, `[~]` (в работе),
  `[x]`, `[!]` (заблокирована).

---

## 7. Риски и митигция

| Риск | Вероятность | Влияние | Митигция |
|---|---|---|---|
| RPA-pickle подмножество окажется неполным (экзотические версии) | средняя | среднее | Тесты на реальных `.rpa`; fallback: optional sidecar unrpa |
| Парсер не покроет редкие конструкции Ren'Py | высокая | среднее | Принцип «не уверен — не трогай»: строка остаётся uneditable, файл не портится; фикстурный тест-сьют пополняется из реальных проектов |
| PyInstaller-сборка unrpyc на разных ОС в CI | средняя | среднее | Матрица CI; ручная проверка; возможность отключить фичу настройкой |
| Google Translate gtx-эндпоинт нестабилен/заблокирован | средняя | низкое | Ретраи; пометка «experimental»; альтернатива — перевод через LLM-провайдера |
| Большие файлы (>10k строк) тормозят фронт | низкая | среднее | Виртуализация; пагинация items из Rust при >5k |
| Изменение REST API Gemini | средняя | низкое | Изоляция в `rpy-ai`; версионирование эндпоинта v1beta |

---

## 8. Бэклог (будущее, вне линий 0.99/1.X)

- Редактирование ATL/стилей/image-блоков.
- Переупаковка `.rpa`.
- Diff-view оригинал/перевод; TMX/PO экспорт-импорт переводов.
- Проверка синтаксиса Ren'Py (запуск renpy.exe lint, если установлен).
- Мгновенный preview текста с тегами.
- Плагины/скрипты.
