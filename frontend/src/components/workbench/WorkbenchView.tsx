import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MergeScope, RejectTarget } from "../../api/types";
import { type FilterPreset, useRetrStore } from "../../store/retr";
import { IconCheck, IconClose, IconPanelRight, IconSearch } from "../common/Icons";
import { EntryRowItem } from "./EntryRowItem";
import { WorkbenchSidebar } from "./WorkbenchSidebar";

export function WorkbenchView() {
  const project = useRetrStore((s) => s.project);
  const entries = useRetrStore((s) => s.entries);
  const entriesLoading = useRetrStore((s) => s.entriesLoading);
  const selectedFileId = useRetrStore((s) => s.selectedFileId);
  const selectedSceneLabel = useRetrStore((s) => s.selectedSceneLabel);
  const filterPreset = useRetrStore((s) => s.filterPreset);
  const searchQuery = useRetrStore((s) => s.searchQuery);
  const selectedEntryId = useRetrStore((s) => s.selectedEntryId);
  const inspectorOpen = useRetrStore((s) => s.inspectorOpen);
  const tmMatch = useRetrStore((s) => s.tmMatch);

  const setFilterPreset = useRetrStore((s) => s.setFilterPreset);
  const setSearchQuery = useRetrStore((s) => s.setSearchQuery);
  const setInspectorOpen = useRetrStore((s) => s.setInspectorOpen);
  const acceptScope = useRetrStore((s) => s.acceptScope);
  const rejectScope = useRetrStore((s) => s.rejectScope);
  const exportTl = useRetrStore((s) => s.exportTl);
  const setDraft = useRetrStore((s) => s.setDraft);
  const commitDraft = useRetrStore((s) => s.commitDraft);

  const [localSearch, setLocalSearch] = useState(searchQuery);
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  // Debounced FTS5 search
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (localSearch !== searchQuery) {
        void setSearchQuery(localSearch);
      }
    }, 180);
    return () => window.clearTimeout(id);
  }, [localSearch, searchQuery, setSearchQuery]);

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      const row = entries[index];
      return row && row.pending_staged.length > 0 ? 154 : 88;
    },
    overscan: 10,
  });

  // Scroll to selected entry when jumping from QA panel
  useEffect(() => {
    if (selectedEntryId === null) return;
    const idx = entries.findIndex((e) => e.id === selectedEntryId);
    if (idx >= 0) {
      virtualizer.scrollToIndex(idx, { align: "center" });
    }
  }, [selectedEntryId, entries, virtualizer]);

  const selectedEntry = useMemo(
    () => entries.find((e) => e.id === selectedEntryId) ?? null,
    [entries, selectedEntryId],
  );

  const currentScope: MergeScope = useMemo(() => {
    if (selectedFileId !== null && selectedSceneLabel !== undefined) {
      return { kind: "scene", file_id: selectedFileId, scene_label: selectedSceneLabel };
    }
    if (selectedFileId !== null) {
      return { kind: "file", file_id: selectedFileId };
    }
    return { kind: "all" };
  }, [selectedFileId, selectedSceneLabel]);

  const currentRejectTarget: RejectTarget = currentScope;

  if (!project) {
    return (
      <div className="wb-wrap">
        <section className="wb-editor" style={{ justifyContent: "center", alignItems: "center" }}>
          <div className="hud-muted">Откройте проект Ren&apos;Py, чтобы работать в Workbench.</div>
        </section>
      </div>
    );
  }

  const ov = project.overview;
  const qaTotal = ov.qa_error_count + ov.qa_warning_count;

  const filterChips: ReadonlyArray<{ id: FilterPreset; label: string }> = [
    { id: "all", label: "Все" },
    { id: "untranslated", label: `Неперев. (${ov.untranslated_count})` },
    { id: "draft", label: `Draft (${ov.draft_count})` },
    { id: "approved", label: `Approved (${ov.approved_count})` },
    { id: "staged", label: `Staged (${ov.pending_staged_count})` },
    ...(ov.conflict_staged_count > 0
      ? [{ id: "conflicts" as const, label: `Конфликты (${ov.conflict_staged_count})` }]
      : []),
    { id: "qa", label: `QA (${qaTotal})` },
    { id: "bookmarked", label: "★" },
  ];

  return (
    <div className="wb-wrap" data-testid="workbench-view">
      <WorkbenchSidebar />

      <section className="wb-editor">
        {/* Toolbar: Filter chips + FTS5 Search + Merge Bar */}
        <div className="wb-toolbar">
          <div className="chip-row">
            {filterChips.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={`filter-chip ${filterPreset === ch.id && !searchQuery ? "active" : ""}`}
                onClick={() => void setFilterPreset(ch.id)}
              >
                {ch.label}
              </button>
            ))}
          </div>

          <div className="wb-search-row">
            <div className="search-box">
              <IconSearch size={12} />
              <input
                type="text"
                placeholder="FTS5 поиск по проекту…"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
              />
              {localSearch && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 16, height: 16 }}
                  onClick={() => {
                    setLocalSearch("");
                    void setSearchQuery("");
                  }}
                >
                  <IconClose size={10} />
                </button>
              )}
            </div>

            {ov.pending_staged_count > 0 && (
              <>
                <button
                  type="button"
                  className="m3-btn success sm"
                  onClick={() => void acceptScope(currentScope, true)}
                  title="Принять чистые (QA OK, без конфликтов) предложения в статус Draft"
                >
                  <IconCheck size={11} /> Clean → Draft
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void acceptScope(currentScope, false)}
                >
                  Accept All
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void rejectScope(currentRejectTarget)}
                >
                  Reject
                </button>
              </>
            )}

            <button
              type="button"
              className={`icon-btn ${inspectorOpen ? "active" : ""}`}
              title="Инспектор контекста и Translation Memory"
              onClick={() => setInspectorOpen(!inspectorOpen)}
            >
              <IconPanelRight size={14} />
            </button>
          </div>
        </div>

        {/* External Disk Modification Tripwire Banner */}
        {project.external_modified.length > 0 && (
          <div className="external-banner">
            <span>
              Внешние изменения на диске ({project.external_modified.length}):{" "}
              {project.external_modified.slice(0, 3).join(", ")}
            </span>
            <button
              type="button"
              className="m3-btn danger sm"
              onClick={() => void exportTl(true)}
            >
              Перезаписать при Sync
            </button>
          </div>
        )}

        {/* Virtualized Entries Body */}
        <div className="entries-viewport" ref={parentRef}>
          {entriesLoading ? (
            <div className="hud-muted" style={{ padding: 14 }}>
              Загрузка строк…
            </div>
          ) : entries.length === 0 ? (
            <div className="hud-muted" style={{ padding: 14 }}>
              По текущему фильтру строк нет.
            </div>
          ) : (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualizer.getVirtualItems().map((vItem) => {
                const entry = entries[vItem.index];
                if (!entry) return null;
                const prev = vItem.index > 0 ? entries[vItem.index - 1] : null;
                const prevDirs = prev?.context?.stage_directions?.join("|") ?? "";
                const curDirs = entry.context?.stage_directions?.join("|") ?? "";
                const showStageStrip = curDirs !== "" && curDirs !== prevDirs;

                return (
                  <div
                    key={entry.id}
                    data-index={vItem.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${vItem.start}px)`,
                    }}
                  >
                    <EntryRowItem
                      entry={entry}
                      showStageStrip={showStageStrip}
                      isSelected={entry.id === selectedEntryId}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Collapsible Right Inspector (Context + TM + Metadata) */}
      {inspectorOpen && (
        <aside className="wb-inspector" aria-label="Инспектор строки">
          <div className="wb-side-head">
            <span className="sb-title">Инспектор</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setInspectorOpen(false)}
              aria-label="Скрыть инспектор"
            >
              <IconClose size={12} />
            </button>
          </div>
          <div className="insp-body">
            {!selectedEntry ? (
              <div className="hud-muted">Выберите строку, чтобы увидеть контекст и TM.</div>
            ) : (
              <>
                <div className="insp-card">
                  <span className="sb-title">Метаданные</span>
                  <div className="hud-row">
                    <span className="hud-muted">ID / rev</span>
                    <span className="hud-mono">
                      #{selectedEntry.id} · r{selectedEntry.rev}
                    </span>
                  </div>
                  {selectedEntry.tl_id && (
                    <div className="hud-row">
                      <span className="hud-muted">tl_id</span>
                      <span className="hud-mono">{selectedEntry.tl_id}</span>
                    </div>
                  )}
                  <div className="hud-row">
                    <span className="hud-muted">Сцена</span>
                    <span className="hud-mono">{selectedEntry.scene_label ?? "—"}</span>
                  </div>
                  {selectedEntry.context?.source_file && (
                    <div className="hud-row">
                      <span className="hud-muted">Источник</span>
                      <span className="hud-mono">
                        {selectedEntry.context.source_file}
                        {selectedEntry.context.line ? `:${selectedEntry.context.line}` : ""}
                      </span>
                    </div>
                  )}
                </div>

                {selectedEntry.context && selectedEntry.context.stage_directions.length > 0 && (
                  <div className="insp-card">
                    <span className="sb-title">Ремарки сцены (AST)</span>
                    {selectedEntry.context.stage_directions.map((d, i) => (
                      <div key={i} className="hud-mono">
                        {d}
                      </div>
                    ))}
                  </div>
                )}

                <div className="insp-card">
                  <span className="sb-title">Translation Memory</span>
                  {tmMatch ? (
                    <>
                      <div>{tmMatch.translated_text}</div>
                      <div className="hud-row">
                        <span className="hud-muted">Использований: {tmMatch.hits}</span>
                        <button
                          type="button"
                          className="m3-btn tonal sm"
                          onClick={() => {
                            setDraft(selectedEntry.id, tmMatch.translated_text);
                            void commitDraft(selectedEntry.id);
                          }}
                        >
                          Применить
                        </button>
                      </div>
                    </>
                  ) : (
                    <span className="hud-muted">Точных совпадений в TM нет</span>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
