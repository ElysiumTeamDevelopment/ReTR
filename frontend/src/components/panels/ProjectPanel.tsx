import { useProjectStore } from "../../store/project";
import { useUiStore } from "../../store/ui";
import { openProjectDialog } from "../../actions";
import type { TreeEntry } from "../../api/types";

function TreeNode({ entry, depth }: { entry: TreeEntry; depth: number }) {
  const expanded = useProjectStore((s) => (entry.is_dir ? !!s.expanded[entry.path] : false));
  const children = useProjectStore((s) => (entry.is_dir ? s.entries[entry.path] : undefined));
  const toggleDir = useProjectStore((s) => s.toggleDir);
  const activateFile = useProjectStore((s) => s.activateFile);

  const pad = { paddingLeft: `${depth * 14 + 8}px` };

  if (!entry.is_dir) {
    return (
      <button
        className="tree-file"
        style={pad}
        title={entry.path}
        onClick={() => void activateFile(entry.path)}
      >
        <span className="tree-icon">•</span>
        {entry.name}
      </button>
    );
  }

  return (
    <div className="tree-dir">
      <button className="tree-dir-toggle" style={pad} onClick={() => void toggleDir(entry.path)}>
        <span className="tree-icon">{expanded ? "▾" : "▸"}</span>
        {entry.name}
      </button>
      {expanded &&
        (children ?? []).map((child) => (
          <TreeNode key={child.path} entry={child} depth={depth + 1} />
        ))}
    </div>
  );
}

export function ProjectPanel() {
  const root = useProjectStore((s) => s.root);
  const entries = useProjectStore((s) => (s.root ? s.entries[s.root] : undefined));
  const preparing = useProjectStore((s) => s.preparing);
  const progress = useProjectStore((s) => s.progress);
  const prepare = useProjectStore((s) => s.prepare);
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);

  return (
    <aside className="search-panel project-panel">
      <div className="panel-header">
        <span>Project</span>
        <button className="panel-close" onClick={() => setLeftPanel(null)} aria-label="Close panel">
          ×
        </button>
      </div>

      <div className="panel-actions">
        <button className="btn" onClick={() => void openProjectDialog()}>
          Open Folder
        </button>
        <button
          className="btn"
          disabled={root === null || preparing}
          onClick={() => void prepare(false)}
        >
          {preparing ? "Preparing…" : "Prepare"}
        </button>
      </div>

      {preparing && progress !== null && (
        <div className="project-progress">
          <div className="project-progress-bar">
            <div
              className="project-progress-fill"
              style={{
                width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
              }}
            />
          </div>
          <span className="project-progress-text">
            {progress.done}/{progress.total}
            {progress.message ? ` — ${progress.message}` : ""}
          </span>
        </div>
      )}

      {root === null ? (
        <p className="panel-hint">Open a Ren'Py project folder to browse and prepare scripts.</p>
      ) : (
        <div className="project-tree">
          {(entries ?? []).map((entry) => (
            <TreeNode key={entry.path} entry={entry} depth={0} />
          ))}
          {(entries ?? []).length === 0 && <p className="panel-hint">No .rpy files found.</p>}
        </div>
      )}
    </aside>
  );
}
