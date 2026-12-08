# CONTRIBUTING — rpyEdit

Спасибо за интерес к проекту! Основные правила и процессы.

## Стек и окружение

- Rust stable (версия — `rust-toolchain.toml`), cargo workspace: `crates/*`, `src-tauri`.
- Node.js LTS; фронтенд в `frontend/` (React 18 + TypeScript strict + Vite).
- Python 3.12 + PyInstaller — только для сборки sidecar `rpyedit-unrpyc`.
- Windows PowerShell 5.1: скрипты сборки sidecar только ASCII (кириллица ломает парсер).

## Подготовка

```bash
npm install --prefix frontend
npm run dev          # окно приложения + vite dev-сервер
```

## Процесс

- Ветки: `main` (CI зелёный) + `feat/<area>-<short>`, фиксы `fix/<issue>`.
- Коммиты: Conventional Commits (`feat(core): …`, `fix(ai): …`, `docs: …`).
- Definition of Done: код + тесты (где применимо) + чистые линтеры + отметка в `docs/TODO.md`.
- Трекинг задач: `docs/TODO.md` — единственный источник; статусы `[ ]`, `[~]`, `[x]`, `[!]`.
- Детали реализации, решения и подводные камни — в `docs/DETAILS.md` (пополнять каждую сессию).
- Идеи вне текущего плана — в `docs/BRAINSTORM.md`.

## Проверки перед коммитом

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run test
npm --prefix frontend run format:check
```

## Архитектурные правила (кратко)

- IPC — snake_case целиком (аргументы и ответы), `#[tauri::command(rename_all = "snake_case")]` —
  не переводить на camelCase (зеркалирование типов Rust, ARCH §5).
- Состояние документов владеет Rust; фронт получает снапшоты и шлёт команды.
- Принцип парсера «не уверен — не трогай»: нераспознанная строка остаётся uneditable.
- API-ключи — только keyring (никогда в JSON/логах).
- Не повторять дефекты legacy — таблица уроков в `docs/PLAN.md` §2.

## Тесты на реальном материале

- `test-rpy/` (НЕ в git): фикстуры direct/translate для roundtrip-тестов — тест
  `src-tauri/tests/commands.rs::real_game_files_open_and_roundtrip` авто-скипается без них.
- `test-rpy/testmod/` (НЕ в git, ~260 МБ): реальный мод RoseBonds — тесты
  `crates/rpy-rpa/tests/real_mod.rs` и пайплайн-тесты `src-tauri` авто-скипаются без него.
- Sidecar-бинарник: тесты декомпиляции авто-скипаются, если бинарник не собран
  (`sidecar/build/build.ps1` / `build.sh`).

## Релиз

1. Обновить версию: `tauri.conf.json` (bundle), workspace `Cargo.toml`, `frontend/package.json`.
2. Запушить тег `v<версия>` — workflow `release.yml` собирает бандлы
   (NSIS/MSI, deb/AppImage, dmg) и создаёт черновик релиза.
3. Автообновление: артефакты подписываются ключом updater'а. Приватный ключ —
   в секретах репозитория (`UPDATER_PRIVATE_KEY`, `UPDATER_PRIVATE_KEY_PASSWORD`),
   публичный — в `tauri.conf.json` (`plugins.updater.pubkey`). При смене ключа
   обновления у старых версий перестанут устанавливаться — ключ не терять.
4. После проверки черновика — опубликовать релиз.
