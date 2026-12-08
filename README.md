# rpyEdit

Десктопный редактор скриптов Ren'Py (`.rpy`) с ИИ-помощью и машинным переводом.
Полная перепись legacy-версии (Python/PyQt6) на стеке **Rust (Tauri v2) + React/TypeScript**.

## Возможности

- **Lossless-парсер Ren'Py**: файл без правок сохраняется байт-в-байт (roundtrip-гарантия,
  EOL/BOM, escaped-кавычки, triple-quoted блоки).
- Режимы **direct** и **translate** (автодетект, пары «оригинал → перевод»).
- Inline-редактирование строк, поиск/замена (literal + regex), undo/redo,
  вставка/удаление строк, маркеры `# rpyedit-breakpoint` (совместимость с legacy 1:1).
- **Проекты**: нативная распаковка `.rpa` (RPA-2.0/3.x), декомпиляция `.rpyc`
  (sidecar unrpyc), дерево проекта, отчёт подготовки.
- **ИИ и машинный перевод** (0.99): AI refine через Google Gemini / OpenAI-совместимые
  API (с выбором режима reasoning), Google Translate (одиночный и пакетный),
  API-ключи в OS keychain.
- Вкладки, горячие клавиши, русский и английский интерфейс, тёмная/светлая тема,
  автообновление, миграция конфигурации legacy-версии.

## Установка

Готовые установщики — в [релизах GitHub](https://github.com/SDV284/rpyedit/releases):

- **Windows**: NSIS-установщик (`.exe`) или MSI.
- **Linux**: `.deb` и AppImage (для AppImage: `chmod +x *.AppImage && ./rpyEdit_*.AppImage`).
- **macOS**: `.dmg`.

Для декомпиляции `.rpyc` установщики уже содержат sidecar `rpyedit-unrpyc`.
Без него приложение работает; декомпиляция помечается недоступной (отчёт подготовки).

## Использование

### Открытие файлов и проектов

- **Файл → Открыть…** (Ctrl+O) — один или несколько `.rpy` (дубликаты не открываются повторно).
- **Файл → Открыть проект…** — папка игры Ren'Py: `.rpa` распаковываются, `.rpyc`
  декомпилируются (появляется дерево проекта и отчёт подготовки). Распаковка идёт
  рядом с архивом; уже извлечённые файлы пропускаются (маркер `.extracted_by_rpyedit`).
- Режим редактирования определяется автоматически (`screen`-файлы → direct,
  `translate`-блоки → translate); способ выбора настраивается (авто/спрашивать).

### Редактирование

- Правка — прямо в таблице (Enter — сохранить, Shift+Enter — перенос строки,
  Escape — отмена). В translate-режиме видна колонка оригинала.
- Поиск/замена — панель слева (literal или regex, с учётом регистра или без).
- Маркеры `# rpyedit-breakpoint` — F3 (переключить), F2 (следующий); записываются
  в файл и читаются legacy-версией 1:1.
- Undo/Redo — Ctrl+Z / Ctrl+Shift+Z; «Вернуть» откатывает правку к исходному тексту.
- Вставка/удаление строк — только в direct-режиме (кнопки Add/Delete).

### ИИ и перевод

- Верхняя панель: целевой/исходный язык, провайдер, модель, режим reasoning.
- **AI** — правка выбранной строки по инструкции (диалог с предложением, применение
  с проверкой `[переменных]`).
- **GTranslate** — быстрый перевод выбранной строки; **Batch GTranslate** — пакетный
  перевод выбранных строк (job с прогрессом и отменой).
- API-ключи: Настройки → API Keys… (хранятся только в связке ключей ОС).

### Горячие клавиши

| Клавиши | Действие |
|---|---|
| Ctrl+O | Открыть файлы |
| Ctrl+S / Ctrl+Shift+S | Сохранить / Сохранить все |
| Ctrl+W | Закрыть вкладку |
| Ctrl+Q | Выход |
| Ctrl+Z / Ctrl+Shift+Z | Undo / Redo |
| Ctrl+Up / Ctrl+Down | Предыдущая / следующая строка |
| F2 / F3 | Следующий маркер / переключить маркер |

## Статус и планы

| Версия | Состав | Статус |
|---|---|---|
| **0.99** — первый релиз | Редактор + проекты/декомпиляция + минимальный ИИ/МТ: Google Translate (одиночный и batch), AI refine через Gemini / OpenAI-совместимые (с выбором режима reasoning), ключи в OS keychain; i18n (ru/en), темы, updater, установщики | код готов (фазы 0–5); перед релизом: GUI-прогон и тег `v0.99.0` |
| **1.X** | «Глубокий» перевод: batch AI-перевод файла/проекта, глоссарии персонажей/терминов, память переводов и консистентность | запланировано |

Подробности: [PLAN.md](docs/PLAN.md) — план и вехи, [TODO.md](docs/TODO.md) — задачи,
[ARCH.md](docs/ARCH.md) — архитектура и IPC, [DETAILS.md](docs/DETAILS.md) — заметки разработки,
[BRAINSTORM.md](docs/BRAINSTORM.md) — идеи, не вошедшие в архитектуру,
[CONTRIBUTING.md](CONTRIBUTING.md) — участие в разработке.

## Разработка

Требования: Rust (stable, см. `rust-toolchain.toml`), Node.js LTS,
опционально Python 3.12 + PyInstaller (только для сборки sidecar).

```bash
npm install --prefix frontend
npm run dev                # tauri dev: окно приложения + vite
```

### Тесты и линтеры

```bash
cargo test --workspace
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings

npm --prefix frontend run test        # vitest
npm --prefix frontend run lint        # eslint
npm --prefix frontend run typecheck   # tsc --noEmit
```

### Sidecar unrpyc (опционально)

Для декомпиляции `.rpyc` нужен собранный бинарник sidecar:

```powershell
./sidecar/build/build.ps1   # Windows (build.sh — Linux/macOS)
```

Без бинарника приложение работает; декомпиляция помечается недоступной.

## Структура

```
crates/rpy-core    # парсер/модель Ren'Py, поиск, правки, маркеры
crates/rpy-rpa     # распаковка RPA-2.0/3.x (zlib + подмножество pickle)
crates/rpy-ai      # ИИ-провайдеры (Gemini, OpenAI-compat, Google Translate)
src-tauri          # бэкенд Tauri v2: сессии, undo, настройки, jobs, sidecar, updater
frontend           # фронтенд React 18 + TypeScript (Vite): i18n ru/en, темы
sidecar            # обёртка unrpyc (Python, сборка PyInstaller)
legacy             # исходники старой версии — референс для паритета
test-rpy           # фикстуры реальных .rpy (в git не хранится, тесты авто-скипаются)
```

## Лицензия

MIT — см. [LICENSE](LICENSE).

Проект включает код декомпилятора [unrpyc](https://github.com/Shizmob/unrpyc)
(MIT, Copyright (c) 2012–2024 Yuri K. Schlesner, CensoredUsername, Jackmcbarn) —
каталоги `sidecar/unrpyc/unrpyc_lib/` и `legacy/utils/unrpyc_lib/`.
