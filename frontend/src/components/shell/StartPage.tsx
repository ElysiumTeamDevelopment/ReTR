import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { pickProjectFolder } from "../../api/dialogs";
import { isSameOpenProject, useRetrStore } from "../../store/retr";
import { Wordmark } from "../brand/Wordmark";
import { IconArrowRight, IconClose } from "../common/Icons";
import { SettingIcon } from "../settings/controls";

interface StartPageProps {
  overlay?: boolean;
}

export function StartPage({ overlay = false }: StartPageProps) {
  const { t } = useTranslation();
  const project = useRetrStore((s) => s.project);
  const uiMode = useRetrStore((s) => s.uiMode);
  const preparing = useRetrStore((s) => s.preparing);
  const preparePrompt = useRetrStore((s) => s.preparePrompt);
  const recent = useRetrStore((s) => s.recentProjects);
  const openProject = useRetrStore((s) => s.openProject);
  const remove = useRetrStore((s) => s.removeRecentProject);
  const inspect = useRetrStore((s) => s.inspectFolderForOpen);
  const settings = useRetrStore((s) => s.setSettingsOpen);
  const returnToWork = useRetrStore((s) => s.returnToWork);
  const enterWithoutProject = useRetrStore((s) => s.enterWithoutProject);

  const returnBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!overlay) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    returnBtnRef.current?.focus();
  }, [overlay]);

  const chooseFolder = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspect(folder);
  };

  const hasWork = Boolean(project || preparing || preparePrompt);
  const modeLabel = uiMode === "workbench" ? "Workbench" : "Agent";
  const workMeta = project
    ? `${project.name} · tl/${project.target_lang} · ${modeLabel}`
    : preparing
      ? `${preparing.gameRoot.split(/[\\/]/).filter(Boolean).pop() ?? t("Проект")} · tl/${preparing.targetLang} · ${t("Подготовка")}`
      : preparePrompt
        ? `${preparePrompt.name} · ${t("Подготовка")}`
        : t("Agent · проекты и настройки");

  const actions = [
    {
      icon: "folder",
      label: t("Открыть игру"),
      detail: t("Папка проекта Ren’Py"),
      run: chooseFolder,
    },
    {
      icon: "link",
      label: t("Подключить ИИ"),
      detail: t("Аккаунт, API или сервер"),
      run: () => settings(true),
    },
    {
      icon: "display",
      label: t("Интерфейс"),
      detail: t("Тема, плотность и анимации"),
      run: () => settings(true, "appearance"),
    },
  ] as const;

  const handleRecentClick = (gameRoot: string, targetLang: string) => {
    if (isSameOpenProject(project, gameRoot, targetLang)) {
      returnToWork();
      return;
    }
    void openProject(gameRoot, targetLang);
  };

  return (
    <main
      className={`start-page ${overlay ? "is-overlay" : ""}`}
      data-testid="start-page"
    >
      <div className="start-layout">
        <section className="start-brand">
          <div className="start-kicker">
            <i className="retr-stripes" />
            Ren’Py
          </div>
          <Wordmark />
          <h1>
            {t("Среда перевода")}
            <br /> {t("визуальных новелл")}
          </h1>
        </section>
        <div className="start-body">
          <button
            ref={returnBtnRef}
            type="button"
            className={`start-return ${hasWork ? "has-work" : ""}`}
            onClick={() => (hasWork ? returnToWork() : enterWithoutProject())}
            data-testid={hasWork ? "start-return-btn" : "start-enter-without-project-btn"}
          >
            <span className="start-return-main">
              <strong>{hasWork ? t("Вернуться к работе") : t("К работе без проекта")}</strong>
              <span className="start-return-meta">{workMeta}</span>
            </span>
            <IconArrowRight size={17} className="start-return-arrow" />
          </button>

          <div className="start-actions">
            {actions.map(({ icon, label, detail, run }, idx) => (
              <button key={icon} type="button" className="start-action" onClick={() => void run()}>
                <span className="start-symbol">
                  <SettingIcon name={icon} size={25} />
                </span>
                <span className="start-number">0{idx + 1}</span>
                <span className="start-description">
                  <strong>{label}</strong>
                  <span>{detail}</span>
                </span>
                <SettingIcon name="arrow" size={21} />
              </button>
            ))}
          </div>
          {recent.length > 0 && (
            <section className="start-recents" aria-label={t("Недавние проекты")}>
              <h2 className="settings-eyebrow">{t("Недавние проекты")}</h2>
              {recent.map((item) => {
                const total = item.overview?.total_entries ?? 0;
                const translated = total - (item.overview?.untranslated_count ?? 0);
                const isCurrent = isSameOpenProject(project, item.game_root, item.target_lang);
                return (
                  <div className={`recent-line ${isCurrent ? "is-current" : ""}`} key={item.game_root}>
                    <button
                      type="button"
                      className="recent-open"
                      disabled={!item.exists}
                      onClick={() => handleRecentClick(item.game_root, item.target_lang)}
                      title={item.game_root}
                    >
                      <SettingIcon name="folder" />
                      <strong>{item.name}</strong>
                      <span>tl/{item.target_lang}</span>
                      <span>
                        {!item.exists
                          ? t("Папка не найдена")
                          : isCurrent
                            ? t("Открыт")
                            : total
                              ? `${Math.round((translated * 100) / total)}%`
                              : "—"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("Убрать из списка")}
                      aria-label={t("Убрать {{name}} из списка", { name: item.name })}
                      onClick={() => void remove(item.game_root)}
                    >
                      <IconClose />
                    </button>
                  </div>
                );
              })}
            </section>
          )}
          <div className="start-foot">
            <span>
              <SettingIcon name="info" size={15} />
              {t("Можно работать без ИИ")}
            </span>
            <button type="button" onClick={() => settings(true)}>
              {t("Настройки")} <kbd>Ctrl + ,</kbd>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
