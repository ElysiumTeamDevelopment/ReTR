import { useUiStore } from "../../store/ui";

export function ActivityBar() {
  const leftPanel = useUiStore((s) => s.leftPanel);
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  return (
    <nav className="activity-bar">
      <button
        className={`activity-btn ${leftPanel === "search" ? "active" : ""}`}
        title="Search panel"
        onClick={() => setLeftPanel(leftPanel === "search" ? null : "search")}
      >
        Find
      </button>
      <button
        className={`activity-btn ${leftPanel === "project" ? "active" : ""}`}
        title="Project panel"
        onClick={() => setLeftPanel(leftPanel === "project" ? null : "project")}
      >
        Proj
      </button>
      <div className="activity-spacer" />
      <button className="activity-btn" title="Settings" onClick={() => setSettingsOpen(true)}>
        Sets
      </button>
    </nav>
  );
}
