import { useTranslation } from "react-i18next";
import { requestCloseTab } from "../../actions";
import { useSessionStore } from "../../store/session";

export function TabBar() {
  const { t } = useTranslation();
  const tabs = useSessionStore((s) => s.tabs);
  const activeDocId = useSessionStore((s) => s.activeDocId);
  const setActive = useSessionStore((s) => s.setActive);

  if (tabs.length === 0) return null;

  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => (
        <div
          key={tab.doc_id}
          role="tab"
          aria-selected={tab.doc_id === activeDocId}
          className={`tab ${tab.doc_id === activeDocId ? "tab-active" : ""}`}
          title={tab.path}
          onClick={() => void setActive(tab.doc_id)}
        >
          <span className="tab-title">
            {tab.modified && <span className="tab-mod">*</span>}
            {tab.title}
          </span>
          <button
            className="tab-close"
            aria-label={t("tabs.closeAria", { title: tab.title })}
            onClick={(e) => {
              e.stopPropagation();
              void requestCloseTab(tab.doc_id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
