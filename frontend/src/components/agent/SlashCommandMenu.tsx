export interface SlashCommandDef {
  command: string;
  label: string;
  description: string;
  /** Если true — вставляет команду с пробелом в поле ввода вместо немедленного запуска. */
  needsArg?: boolean;
}

export const SLASH_COMMANDS: ReadonlyArray<SlashCommandDef> = [
  {
    command: "/qa",
    label: "/qa",
    description: "Пересчитать QA-проверку по проекту",
  },
  {
    command: "/sync",
    label: "/sync",
    description: "Экспортировать изменённые файлы в game/tl/",
  },
  {
    command: "/bible",
    label: "/bible",
    description: "Открыть Библию перевода (правила, персонажи, глоссарий)",
  },
  {
    command: "/compact",
    label: "/compact",
    description: "Сжать контекст текущей сессии в структурированную сводку",
  },
  {
    command: "/batch",
    label: "/batch",
    description: "Запустить фоновый батч-перевод (BatchEngine)",
  },
  {
    command: "/workbench",
    label: "/workbench",
    description: "Переключиться в табличный редактор ITE Workbench",
  },
  {
    command: "/search ",
    label: "/search <текст>",
    description: "Найти реплики по проекту в Workbench",
    needsArg: true,
  },
];

export function filterSlashCommands(input: string): SlashCommandDef[] {
  if (!input.startsWith("/") || input.includes("\n")) return [];
  const token = input.trimStart();
  // Если после команды уже введён аргумент (например `/search hello`), меню скрываем.
  if (token.includes(" ")) return [];
  const q = token.toLowerCase();
  return SLASH_COMMANDS.filter(
    (c) =>
      c.command.toLowerCase().startsWith(q) ||
      c.label.toLowerCase().includes(q.slice(1)) ||
      c.description.toLowerCase().includes(q.slice(1)),
  );
}

interface SlashCommandMenuProps {
  items: SlashCommandDef[];
  selectedIndex: number;
  onSelect: (cmd: SlashCommandDef) => void;
  onHover: (idx: number) => void;
}

export function SlashCommandMenu({
  items,
  selectedIndex,
  onSelect,
  onHover,
}: SlashCommandMenuProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="slash-menu"
      role="listbox"
      aria-label="Доступные слэш-команды"
      data-testid="slash-command-menu"
    >
      <div className="slash-menu-head">Команды ReTR · ↑↓ выбор · Enter / Tab</div>
      {items.map((item, idx) => (
        <button
          key={item.command}
          type="button"
          role="option"
          aria-selected={idx === selectedIndex}
          className={`slash-item ${idx === selectedIndex ? "active" : ""}`}
          onMouseEnter={() => onHover(idx)}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(item);
          }}
          data-testid={`slash-opt-${item.command.trim().replace("/", "")}`}
        >
          <span className="slash-cmd">{item.label}</span>
          <span className="slash-desc">{item.description}</span>
        </button>
      ))}
    </div>
  );
}
