import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

export function SearchPanel() {
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);
  const session = useSessionStore();

  const canSearch = session.activeDocId !== null && search.query.length > 0;

  return (
    <aside className="search-panel">
      <div className="panel-header">
        <span>Search</span>
        <button className="panel-close" onClick={() => setLeftPanel(null)} aria-label="Close panel">
          ×
        </button>
      </div>
      <label className="field">
        <span>Find</span>
        <input
          value={search.query}
          placeholder="Search text…"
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
        <span>Replace with</span>
        <input
          value={search.replacement}
          placeholder="Replacement…"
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
          Regex
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={search.case_sensitive}
            onChange={(e) => setSearch({ case_sensitive: e.target.checked })}
          />
          Case sensitive
        </label>
      </div>
      <div className="panel-actions">
        <button className="btn" disabled={!canSearch} onClick={() => void session.searchNext()}>
          Find Next
        </button>
        <button className="btn" disabled={!canSearch} onClick={() => void session.replaceCurrent()}>
          Replace
        </button>
        <button className="btn" disabled={!canSearch} onClick={() => void session.replaceAll()}>
          Replace All
        </button>
      </div>
      <p className="panel-hint">Search runs over editable item text only.</p>
    </aside>
  );
}
