import { useState, useEffect, useRef } from "react";
import { api } from "../../api/ipc";
import type { AboutOk, Settings } from "../../api/types";
import { useRetrStore, type SettingsTab } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { normalizeTheme } from "../../theme";
import { useUpdateStore } from "../../updates";
import { Wordmark } from "../brand/Wordmark";
import { IconClose } from "../common/Icons";
import { useDialogKeys } from "../common/useDialogKeys";
import { AgentSettings } from "./AgentSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { ProjectSettings, AboutSettings } from "./ProjectSettings";
import { Connections } from "./Connections";
import { SettingIcon } from "./controls";

const pages = [
  {
    id: "connections",
    icon: "link",
    title: "Подключения",
    intro: "Выберите, куда отправлять текст для перевода.",
  },
  {
    id: "project",
    icon: "folder",
    title: "Перевод и файлы",
    intro: "Язык новых проектов и запись перевода в папку игры.",
  },
  {
    id: "agent",
    icon: "terminal",
    title: "Агент",
    intro: "Ограничения, контекст и распределение задач между моделями.",
  },
  { id: "appearance", icon: "display", title: "Интерфейс", intro: "Изменения применяются сразу." },
  {
    id: "about",
    icon: "info",
    title: "О приложении",
    intro: "Версия ReTR, компоненты и обновления.",
  },
] as const;

export function SettingsDrawer() {
  const open = useRetrStore((s) => s.settingsOpen);
  const settings = useSettingsStore((s) => s.settings);
  return open && settings ? <SettingsWindow settings={settings} /> : null;
}

function SettingsWindow({ settings }: { settings: Settings }) {
  const setOpen = useRetrStore((s) => s.setSettingsOpen);
  const firstTab = useRetrStore((s) => s.settingsTab);
  const [tab, setTab] = useState<SettingsTab>(firstTab);
  const [about, setAbout] = useState<AboutOk | null>(null);
  const setPatch = useSettingsStore((s) => s.setPatch);
  const page = pages.find((p) => p.id === tab) ?? pages[0];
  const dialog = useRef<HTMLElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const updatesOpen = useUpdateStore((s) => s.modalOpen);
  const close = () => setOpen(false);
  useDialogKeys(dialog, close, !updatesOpen);
  useEffect(() => {
    void api
      .appAbout()
      .then(setAbout)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0;
  }, [tab]);
  const selectedTheme = normalizeTheme(settings.theme);
  return (
    <div
      className="settings-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Настройки ReTR"
        data-testid="settings-drawer"
        ref={dialog}
      >
        <div className="settings-modal-head">
          <Wordmark />
          <span className="settings-divider" />
          Настройки
          <div className="settings-switch" role="group" aria-label="Быстрый выбор темы">
            {(["carbon", "index"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={selectedTheme === t}
                onClick={() => void setPatch({ theme: t })}
              >
                <i className={t} />
                {t === "carbon" ? "Carbon" : "Index"}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Закрыть настройки">
            <IconClose size={17} />
          </button>
        </div>
        <div className="settings-modal-body">
          <nav className="settings-nav" aria-label="Разделы настроек">
            <div className="settings-eyebrow">Рабочая среда</div>
            {pages.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-current={tab === p.id ? "page" : undefined}
                className="settings-nav-item"
                onClick={() => setTab(p.id)}
                data-testid={`settings-tab-${p.id}`}
              >
                <SettingIcon name={p.icon} />
                {p.title}
              </button>
            ))}
            <div className="settings-build">
              <i className="retr-stripes" />
              {about?.version ? `v${about.version}` : "ReTR"}
            </div>
          </nav>
          <div className="settings-pane" ref={pane}>
            <header key={tab} className="settings-heading">
              <h2>{page.title}</h2>
              <p>{page.intro}</p>
            </header>
            <div hidden={tab !== "connections"}>
              <Connections />
            </div>
            {tab === "agent" && <AgentSettings settings={settings} />}
            {tab === "appearance" && <AppearanceSettings settings={settings} />}
            {tab === "project" && <ProjectSettings settings={settings} />}
            {tab === "about" && <AboutSettings about={about} settings={settings} />}
          </div>
        </div>
      </section>
    </div>
  );
}
