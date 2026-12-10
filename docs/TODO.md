# TODO.md — Дорожная карта и бэклог ReTR

Актуальная архитектура и инварианты описаны в [RETR_ARCH.md](RETR_ARCH.md).
Ветка разработки — `dev`; `main` — чистая релизная ветка (`--no-ff` мерджи из `dev` и теги `v*`).

---

## 1. Блокеры и полировка к `ReTR v1.0.0`

### 1.1. Агент, MCP и UX
- [x] **16-й MCP-инструмент `cancel_subagent(session_id)`:** разрешить основному агенту останавливать зависших/лишних фоновых субагентов (строго `kind == "subagent"`) через отмену `CancellationToken` и обновление статуса в БД/UI.
- [x] **Стабильный порядок проектов в сайдбаре:** при переключении между проектами не переставлять активный проект наверх `recent_projects` (обновлять только метаданные/время без скачков списка).

### 1.2. Внешние харнессы и лимиты аккаунтов
- [x] **`OpenCode` и `pi` → «Экспериментальные»:** убрать `OpenCode` и `pi` из `OnboardingWizard.tsx`, а в `SettingsDrawer.tsx` вынести их в отдельную секцию с пометкой «Экспериментальные».
- [x] **Живые лимиты Codex и Claude Code до первого хода в чате:**
  - Codex: получать квоты сразу после авторизации (через `codex app-server` `account/rateLimits/read` до создания rollout-файла);
  - Claude Code: официальный `claude auth status --json` определяет авторизацию и тариф (`Pro`/`Max`/`Team`) до первого хода + понятная подсказка, что живые % квот CLI отдаёт вместе с ответом модели (и сохранение всех окон 5ч + 7д без перезаписи).
- [x] **Разделение отображения лимитов:** в `FloatingHud` показывать только лимиты текущего активного харнесса, а сводку по всем подключённым аккаунтам вынести в отдельную модалку по кнопке (`QuotasModal.tsx`).

### 1.3. UX автообновления (`frontend/src/updates.ts` + `SettingsDrawer.tsx`)
- [x] Ненавязчивый бейдж **`↑ vX.Y.Z`** в `TitleBar` / `FloatingHud` после тихой проверки при старте (вместо немедленного модального окна).
- [x] Модалка обновления (`UpdateModal.tsx`) с Changelog (`update.body`), кнопкой **«Пропустить эту версию»** (`skipped_update_version`) и прогресс-баром скачивания (`Started` / `Progress` / `Finished`).
- [x] Вернуть тумблер **«Проверять обновления при запуске»** (`check_updates_on_start`) в `SettingsDrawer.tsx`.

### 1.4. Релизный конвейер `v1.0.0` (1 канал Stable: Windows + Linux + macOS Apple Silicon)
- [x] Переименовать GitHub-репозиторий `SDV284/rpyedit` → `SDV284/ReTR` и обновить `plugins.updater.endpoints`, `bundle.homepage` в `src-tauri/tauri.conf.json`, `repository` в `Cargo.toml`.
- [x] Переписать корневой `README.md` под ReTR (с пометкой про чистую установку относительно `rpyEdit v0.99.0`), оформить GitHub `description` и `topics`.
- [x] Добавить скрипт `scripts/bump-version.{ps1,sh}` для синхронного обновления версии в `Cargo.toml`, `src-tauri/tauri.conf.json`, `frontend/package.json`.
- [x] Завести `CHANGELOG.md` и подставлять секцию текущей версии в `releaseBody` в `.github/workflows/release.yml` (плюс автоопределение `prerelease` для тегов с `-`).
- [~] Выпуск `v1.0.0-beta.1` (Draft Pre-release из `dev`), сбор фидбека; затем финальный мердж `dev` → `main` (`--no-ff`) и тег `v1.0.0`.

---

## 2. Следующий релиз — `ReTR v1.1.0+`

- [ ] **Интеграция с Ren'Py SDK / рантаймом игры:**
  - `▶ Run Game` на целевом языке (`RENPY_LANGUAGE=<lang>`) с живым логом `stdout/stderr`;
  - `Jump to Label` (временный dev-хук `game/tl/<lang>/zz_retr_dev.rpy`, удаляется при релизном экспорте);
  - `Hot Reload` при `Sync to tl/`;
  - запуск штатного `renpy lint` с парсингом ошибок/предупреждений в общую панель QA;
  - Tier-2 `Generate Translations` через установленный SDK (с `retr-unrpyc --generate-tl` как встроенным fallback).
- [ ] **Вкладка Fan / Mod Prep:**
  - сканер непереводимого хардкода по AST (`screen`, `Character`, `define`, `renpy.notify`);
  - безопасная обёртка выбранных литералов в `_("...")` через `rpy-core` с бэкапом в `.retr/backups/`;
  - обратимый `game/tl/<lang>/zz_retr_bootstrap.rpy` (принудительный `config.language` + шрифтовой override под кириллицу/целевой алфавит).

---

## 3. Технический долг и устойчивость (после `v1.0.0`)

- [ ] **Декомпозиция мегафайлов (>1.5k LOC):**
  - `crates/retr-agent/src/harness/mod.rs` (~3.5k LOC) → разбить на `profile.rs`, `detect.rs`, `auth.rs`, `models.rs`, `quotas.rs`;
  - `crates/retr-agent/src/harness/runner.rs` (~2.1k LOC) → разбить по драйверам (`acp.rs`, `claude.rs`, `codex.rs`, `pi.rs`);
  - `crates/retr-agent/src/batch.rs` (~2.4k LOC) → отделить планировщик чанков, `ApiBatchWorker` и `HarnessBatchWorker`;
  - `src-tauri/src/commands/agent.rs` (~2.5k LOC) → разбить на `endpoints.rs`, `harnesses.rs`, `chat.rs`, `batch.rs`, `qa_rules.rs`;
  - `frontend/src/store/retr.ts` (~2.6k LOC) → разбить на слайсы (`projectSlice`, `entriesSlice`, `chatSlice`, `harnessesSlice`, `batchSlice`);
  - `frontend/src/components/settings/SettingsDrawer.tsx` (~1.8k LOC) → разбить по вкладкам.
- [ ] **Golden-тесты `sidecar/unrpyc/tl_gen.py`:** автотесты Python (pytest/unittest) на совпадение `tl_id` и контекста с эталонным выводом Ren'Py 7/8.3/8.4.
- [ ] **OS-уровень песочницы для внешних CLI (опциональный слой 3):** Windows Restricted Token / Job Object, Linux `bwrap` / Landlock, macOS `sandbox-exec`.
- [ ] **Supply-chain гигиена CI/Release:** закрепить GitHub Actions по commit SHA и зафиксировать версию PyInstaller в `sidecar/build/build.{ps1,sh}`.
- [ ] **Ротация логов `retr.log`** (сейчас файл перезаписывается при каждом запуске) и передача MCP bearer-токена Codex через временный config/env вместо аргумента командной строки.
