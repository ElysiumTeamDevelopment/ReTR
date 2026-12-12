import { useRetrStore } from "../../store/retr";
import { ApiConnections } from "./ApiConnections";
import { CliConnections } from "./CliConnections";
import { SettingIcon } from "./controls";
import { isLocalEndpointUrl } from "../../utils/endpointModels";

export function Connections() {
  const endpoints = useRetrStore((s) => s.endpoints);
  const harnesses = useRetrStore((s) => s.harnesses);
  const filter = useRetrStore((s) => s.settingsConnectionsFilter);
  const setFilter = useRetrStore((s) => s.setSettingsConnectionsFilter);
  const total = endpoints.length + harnesses.length;
  const localCount = endpoints.filter((ep) => isLocalEndpointUrl(ep.base_url)).length;
  const choices = [
    ["all", "Все", total],
    ["endpoints", "API", endpoints.length - localCount],
    ["local", "Локальные", localCount],
    ["harnesses", "Программы CLI", harnesses.length],
  ] as const;
  return (
    <>
      <div className="source-filters" role="group" aria-label="Способы подключения">
        {choices.map(([id, name, count]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            data-testid={`settings-tab-${id}`}
            onClick={() => setFilter(id)}
          >
            {name} <span>{count}</span>
          </button>
        ))}
      </div>
      {filter === "all" && total === 0 && (
        <div className="connection-empty">
          {(
            [
              [
                "endpoints",
                "key",
                "По API-ключу",
                "Gemini, OpenRouter, Anthropic и совместимые сервисы",
              ],
              ["local", "local", "Локальный сервер", "Ollama, LM Studio или свой адрес"],
              [
                "harnesses",
                "terminal",
                "Программа на компьютере",
                "Codex, Claude Code и Antigravity",
              ],
            ] as const
          ).map(([id, icon, title, desc]) => (
            <button type="button" key={id} onClick={() => setFilter(id)}>
              <span className="source-icon">
                <SettingIcon name={icon} size={21} />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{desc}</small>
              </span>
              <SettingIcon name="arrow" />
            </button>
          ))}
        </div>
      )}
      {(["endpoints", "local"] as const).map((group) => (
        <div key={group} hidden={filter !== "all" && filter !== group}>
          <ApiConnections manage={filter === group} local={group === "local"} />
        </div>
      ))}
      <div hidden={filter === "endpoints" || filter === "local"}>
        <CliConnections manage={filter === "harnesses"} />
      </div>
      {filter === "all" && total > 0 && (
        <div className="add-source">
          <button type="button" className="m3-btn ghost" onClick={() => setFilter("endpoints")}>
            <SettingIcon name="plus" size={14} />
            API
          </button>
          <button type="button" className="m3-btn ghost" onClick={() => setFilter("local")}>
            <SettingIcon name="plus" size={14} />
            Локальный сервер
          </button>
          <button type="button" className="m3-btn ghost" onClick={() => setFilter("harnesses")}>
            <SettingIcon name="plus" size={14} />
            Программа CLI
          </button>
        </div>
      )}
      <div className="connections-note">
        <SettingIcon name="info" size={15} />
        {filter === "harnesses"
          ? "Каждый профиль ReTR хранит данные входа отдельно. Можно добавить несколько аккаунтов одной программы."
          : filter === "local"
            ? "Запустите сервер, проверьте адрес и загрузите список доступных моделей."
            : filter === "endpoints"
              ? "Ключи сохраняются в системном хранилище."
              : "Можно переводить вручную. Для работы агента выберите одно подключение."}
      </div>
    </>
  );
}
