import { useTranslation } from "react-i18next";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

export function SearchPanel() {
  const { t } = useTranslation();
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);
  const session = useSessionStore();

  const canSearch = session.activeDocId !== null && search.query.length > 0;

  return (
    <aside className="search-panel">
      <div className="panel-header">
        <span>{t("search.title")}</span>
        <button
          className="panel-close"
          onClick={() => setLeftPanel(null)}
          aria-label={t("search.closeAria")}
        >
          ×
        </button>
      </div>
      <label className="field">
        <span>{t("search.find")}</span>
        <input
          value={search.query}
          placeholder={t("search.findPlaceholder")}
          onChange={(e) => setSearch({ query: e.target.value, found_item_id: null })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canSearch) {
              e.preventDefault();
              void session.searchNext();
            }
          }}
        />
      </label>
      <label className="field">
        <span>{t("search.replaceWith")}</span>
        <input
          value={search.replacement}
          placeholder={t("search.replacePlaceholder")}
          onChange={(e) => setSearch({ replacement: e.target.value })}
        />
      </label>
      <div className="field-row">
        <label className="check">
          <input
            type="checkbox"
            checked={search.regex}
            onChange={(e) => setSearch({ regex: e.target.checked })}
          />
          {t("search.regex")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={search.case_sensitive}
            onChange={(e) => setSearch({ case_sensitive: e.target.checked })}
          />
          {t("search.caseSensitive")}
        </label>
      </div>
      <div className="panel-actions">
        <button className="btn" disabled={!canSearch} onClick={() => void session.searchNext()}>
          {t("search.findNext")}
        </button>
        <button className="btn" disabled={!canSearch} onClick={() => void session.replaceCurrent()}>
          {t("search.replace")}
        </button>
        <button className="btn" disabled={!canSearch} onClick={() => void session.replaceAll()}>
          {t("search.replaceAll")}
        </button>
      </div>
      <p className="panel-hint">{t("search.hint")}</p>
    </aside>
  );
}
