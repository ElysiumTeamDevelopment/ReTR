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
- Вкладки, горячие клавиши, настройки, миграция конфигурации legacy-версии.

## Статус и планы

| Версия | Состав | Статус |
|---|---|---|
| **0.99** — первый релиз | Редактор + проекты/декомпиляция + минимальный ИИ/МТ: Google Translate (одиночный и batch), AI refine через Gemini / OpenAI-совместимые (с выбором режима reasoning), ключи в OS keychain | в работе: фазы 0–3 завершены, фаза 4 (ИИ/перевод) — код этапов 4.1 (бэкенд) и 4.2 (фронтенд) завершён, остались ручные прогоны с реальными ключами |
| **1.X** | «Глубокий» перевод: batch AI-перевод файла/проекта, глоссарии персонажей/терминов, память переводов и консистентность | запланировано |

Подробности: [PLAN.md](PLAN.md) — план и вехи, [TODO.md](TODO.md) — задачи,
[ARCH.md](ARCH.md) — архитектура и IPC, [DETAILS.md](DETAILS.md) — заметки разработки.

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
crates/rpy-ai      # ИИ-провайдеры (разрабатывается к 0.99)
src-tauri          # бэкенд Tauri v2: сессии, undo, настройки, jobs, sidecar
frontend           # фронтенд React 18 + TypeScript (Vite)
sidecar            # обёртка unrpyc (Python, сборка PyInstaller)
legacy             # исходники старой версии — референс для паритета
test-rpy           # фикстуры реальных .rpy (testmod/ в git не хранится, ~260 МБ)
```

## Лицензия

MIT — см. [LICENSE](LICENSE).

Проект включает код декомпилятора [unrpyc](https://github.com/Shizmob/unrpyc)
(MIT, Copyright (c) 2012–2024 Yuri K. Schlesner, CensoredUsername, Jackmcbarn) —
каталоги `sidecar/unrpyc/unrpyc_lib/` и `legacy/utils/unrpyc_lib/`.
