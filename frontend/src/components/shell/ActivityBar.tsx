import { useTranslation } from "react-i18next";
import { useUiStore } from "../../store/ui";

export function ActivityBar() {
  const { t } = useTranslation();
  const leftPanel = useUiStore((s) => s.leftPanel);
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  return (
    <nav className="activity-bar">
      <button
        className={`activity-btn ${leftPanel === "search" ? "active" : ""}`}
        title={t("activitybar.findTooltip")}
        onClick={() => setLeftPanel(leftPanel === "search" ? null : "search")}
      >
        {t("activitybar.find")}
      </button>
      <button
        className={`activity-btn ${leftPanel === "project" ? "active" : ""}`}
        title={t("activitybar.projTooltip")}
        onClick={() => setLeftPanel(leftPanel === "project" ? null : "project")}
      >
        {t("activitybar.proj")}
      </button>
      <div className="activity-spacer" />
      <button
        className="activity-btn"
        title={t("activitybar.setsTooltip")}
        onClick={() => setSettingsOpen(true)}
      >
        {t("activitybar.sets")}
      </button>
    </nav>
  );
}
