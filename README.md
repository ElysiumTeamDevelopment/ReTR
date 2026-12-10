# ReTR

**ReTR** (*Integrated Translation Environment for Ren'Py*) — AI-native десктопная среда перевода визуальных новелл на движке Ren'Py, построенная на стеке **Rust (Tauri v2) + SQLite WAL/FTS5 + React/TypeScript**.

> **Важно для пользователей `rpyEdit v0.99.0`:** начиная с `v1.0.0-beta.1`, приложение переименовано в **ReTR** (`com.retr.app`). Установка выполняется как чистая установка рядом с `rpyEdit` — старую версию можно удалить после переноса проектов.

## Возможности

- **Полный `tl`-конвейер из AST:** нативная распаковка `.rpa` (RPA-2.0 / 3.x), батчевая декомпиляция `.rpyc` через встроенный sidecar `retr-unrpyc`, генерация `game/tl/<lang>/*.rpy` прямо из AST и извлечение сценарного контекста (`scene`, `show`, `play`, `Character`) без гонки regex-эвристик.
- **Проектная БД (SQLite WAL + FTS5) с безопасным Review/Merge:**
  - двухслойная модель (`entries` + `staged_edits`) с детектом `stale`-конфликтов по `rev`;
  - строгий цикл ревью (`untranslated` / `draft` / `ai_reviewed` / `approved`), inline-дифф, откатываемые чекпоинты (`checkpoints` + `bible_revisions`) и lossless-запись обратно в `game/tl/` через `rpy-core`.
- **Библия перевода и Translation Memory:** карточки персонажей с таблицей обращений («ты»/«вы»), глоссарий с запрещёнными вариантами, стилевые правила, авто-сборка Библии агентом и бесплатный pre-fill 100%-совпадений из TM.
- **Детерминированный QA-линтер:** проверка `[переменных]`, `{тегов}`, парности кавычек, глоссария и непереведённых строк; анти-читинг инвариант (агент не может молча подавлять критические `Error`-ошибки).
- **Единый агентский контур (16 MCP-инструментов):**
  - встроенный API-драйвер (`OpenAI-compat`, `Gemini Native`, `Anthropic`, локальные `Ollama`/`LM Studio`) с защитой KV-кэша и `/compact`;
  - внешние CLI/ACP-харнессы (**Antigravity (`agy`)**, **OpenAI Codex**, **Claude Code** + экспериментальные `OpenCode` и `pi`) с полной по-профильной изоляцией аккаунтов, локальным Streamable HTTP MCP и контролем квот;
  - фоновые субагенты (`spawn_subagent` / `subagent_status` / `cancel_subagent`) с кросс-харнессной маршрутизацией (`fast`/`strong`) и возобновляемый **BatchEngine v2** (`pipeline` + `autonomous_agent`).
- **Ненавязчивые автообновления:** тихая проверка при запуске с бейджем `↑ vX.Y.Z`, модалкой Changelog, прогресс-баром загрузки и кнопкой «Пропустить эту версию».

## Установка

Готовые установщики и подписанные артефакты обновлений доступны в [GitHub Releases](https://github.com/SDV284/ReTR/releases):

- **Windows:** NSIS-установщик (`.exe`) или `.msi`.
- **Linux:** `.deb` и `.AppImage` (`chmod +x *.AppImage && ./ReTR_*.AppImage`).
- **macOS (Apple Silicon):** `.dmg`.

Установщики уже включают собранный sidecar `retr-unrpyc` для декомпиляции `.rpyc` и генерации `tl/`.

## Быстрый старт

1. При первом запуске пройдите мастер настройки (**Antigravity / Codex / Claude Code** — или сразу перейдите в *Настройки → API Endpoints*, если работаете по API-ключу).
2. Нажмите **«Открыть»** в боковой панели проектов и выберите папку игры/мода Ren'Py.
3. При необходимости ReTR автоматически распакует `.rpa`, сгенерирует `game/tl/<lang>/` и проиндексирует строки в `.retr/project.db`.
4. Работайте в режиме **Agent** (диалог, авто-сборка Библии, субагенты, Batch v2) и переключайтесь в **Workbench** для табличного ревью, QA и синхронизации (`Sync tl/`).

## Разработка и сборка

Требования: Rust stable (`rust-toolchain.toml`), Node.js 22+, Python 3.12 + PyInstaller (только для сборки sidecar).

```bash
# Установка зависимостей фронтенда
npm --prefix frontend install

# Запуск в dev-режиме (Tauri + Vite)
npx --prefix frontend tauri dev

# Сборка sidecar (опционально)
pwsh -File sidecar/build/build.ps1   # Windows
bash sidecar/build/build.sh          # Linux / macOS

# Проверки и тесты
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm --prefix frontend run typecheck && npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build
```

Подробнее об архитектуре и дорожной карте:
- [docs/RETR_ARCH.md](docs/RETR_ARCH.md) — актуальная архитектура, инварианты и MCP-контракт;
- [docs/TODO.md](docs/TODO.md) — дорожная карта (`v1.0.0`, `v1.1.0+` и техдолг);
- [CHANGELOG.md](CHANGELOG.md) — история версий;
- [CONTRIBUTING.md](CONTRIBUTING.md) — правила контрибуции и релизный процесс.

## Лицензия

[MIT](LICENSE)
