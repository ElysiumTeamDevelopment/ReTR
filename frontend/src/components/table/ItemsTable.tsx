import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Item, ItemKind } from "../../api/types";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

const KIND_KEYS: Record<ItemKind, string> = {
  dialogue: "dialogue",
  narration: "narration",
  choice: "choice",
  screen_button: "screenButton",
  screen_label: "screenLabel",
  screen_text_statement: "screenText",
  screen_text_property: "screenProp",
  variable: "variable",
  translate_new: "translateNew",
};

export function kindLabel(kind: ItemKind, t: (key: string) => string): string {
  return t(`table.kinds.${KIND_KEYS[kind]}`);
}

const DIRECT_COLS = "56px 120px 110px minmax(220px, 1fr) 40px 44px";
const TRANSLATE_COLS = "56px 120px 110px minmax(180px, 0.9fr) minmax(220px, 1.1fr) 40px 44px";

function autoResize(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
}

/** Inline-редактирование: textarea с авто-высотой (текст переносится).
 *  Enter — коммит, Shift+Enter — перенос строки (экранируется бэкендом),
 *  Escape — отмена. */
function EditableCell({ item }: { item: Item }) {
  const editItem = useSessionStore((s) => s.editItem);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const skipCommit = useRef(false);
  const draft = useRef<string | null>(null);

  return (
    <textarea
      ref={(el) => {
        inputRef.current = el;
        autoResize(el);
      }}
      className="cell-edit"
      rows={1}
      defaultValue={item.text}
      key={`${item.id}:${item.text}`}
      onFocus={() => {
        draft.current = item.text;
      }}
      onChange={(e) => {
        draft.current = e.target.value;
        autoResize(e.target);
      }}
      onBlur={() => {
        if (skipCommit.current) {
          skipCommit.current = false;
          return;
        }
        const text = draft.current;
        draft.current = null;
        if (text !== null && text !== item.text) {
          void editItem(item.id, text);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          inputRef.current?.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          skipCommit.current = true;
          if (inputRef.current) inputRef.current.value = item.text;
          inputRef.current?.blur();
        }
      }}
    />
  );
}

export function ItemsTable() {
  const { t } = useTranslation();
  const doc = useSessionStore(activeDoc);
  const activeDocId = useSessionStore((s) => s.activeDocId);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const focusRequest = useUiStore((s) => s.focusRequest);
  const foundItemId = useUiStore((s) => s.search.found_item_id);
  const session = useSessionStore();

  const parentRef = useRef<HTMLDivElement>(null);
  /** Якорь Shift-выделения: строка, последняя выбранная без Shift. */
  const anchorRef = useRef<number | null>(null);
  const items = useMemo(() => doc?.items ?? [], [doc]);
  const total = doc?.total ?? 0;
  const hasMore = items.length < total;
  const isTranslate = doc?.meta.mode === "translate";

  useEffect(() => {
    if (selectedIds.length === 1) {
      anchorRef.current = selectedIds[0];
    } else if (selectedIds.length === 0) {
      anchorRef.current = null;
    }
  }, [selectedIds]);

  useEffect(() => {
    anchorRef.current = null;
  }, [activeDocId]);

  const virtualizer = useVirtualizer({
    count: items.length + (hasMore ? 1 : 0),
    getScrollElement: () => parentRef.current,
    estimateSize: () => 30,
    overscan: 15,
    initialRect: { width: 1024, height: 600 },
  });

  useEffect(() => {
    if (!focusRequest || activeDocId === null) return;
    const idx = items.findIndex((i) => i.id === focusRequest.item_id);
    if (idx >= 0) {
      virtualizer.scrollToIndex(idx, { align: "center" });
    }
  }, [focusRequest, items, virtualizer, activeDocId]);

  if (activeDocId === null || !doc) {
    return (
      <div className="table-empty">
        <p>{t("table.empty")}</p>
        <p className="panel-hint">{t("table.emptyHint")}</p>
      </div>
    );
  }

  const cols = isTranslate ? TRANSLATE_COLS : DIRECT_COLS;

  function handleRowClick(e: React.MouseEvent, item: Item, index: number): void {
    if (e.shiftKey) {
      // Диапазон от якоря (последний клик без Shift); Ctrl+Shift добавляет к текущему.
      window.getSelection()?.removeAllRanges();
      const anchorId = anchorRef.current;
      const anchor = anchorId === null ? -1 : items.findIndex((i) => i.id === anchorId);
      if (anchor >= 0) {
        const [lo, hi] = anchor < index ? [anchor, index] : [index, anchor];
        const range = items.slice(lo, hi + 1).map((i) => i.id);
        if (e.ctrlKey || e.metaKey) {
          session.selectMany([...new Set([...selectedIds, ...range])]);
        } else {
          session.selectMany(range);
        }
      } else {
        session.selectOnly(item.id);
      }
      return;
    }
    anchorRef.current = item.id;
    if (e.ctrlKey || e.metaKey) {
      session.toggleSelect(item.id);
      return;
    }
    session.selectOnly(item.id);
  }

  return (
    <div className="items-table">
      <div className="table-head" style={{ gridTemplateColumns: cols }}>
        <span>{t("table.colNumber")}</span>
        <span>{t("table.colType")}</span>
        <span>{t("table.colTag")}</span>
        {isTranslate && <span>{t("table.colOriginal")}</span>}
        <span>{t("table.colEditable")}</span>
        <span>{t("table.colMod")}</span>
        <span>{t("table.colMark")}</span>
      </div>
      <div className="table-scroll" ref={parentRef}>
        <div
          className="table-inner"
          style={{ height: virtualizer.getTotalSize(), position: "relative" }}
        >
          {virtualizer.getVirtualItems().map((vi) => {
            if (hasMore && vi.index === items.length) {
              return (
                <div
                  key="load-more"
                  className="table-row load-more-row"
                  style={{
                    position: "absolute",
                    top: 0,
                    transform: `translateY(${vi.start}px)`,
                    height: vi.size,
                    width: "100%",
                  }}
                >
                  <button
                    className="btn btn-link"
                    onClick={() => void session.loadMore(activeDocId)}
                  >
                    {t("table.loadMore", { count: total - items.length })}
                  </button>
                </div>
              );
            }
            const item = items[vi.index];
            const selected = selectedIds.includes(item.id);
            const cls = [
              "table-row",
              selected ? "row-selected" : "",
              item.modified ? "row-modified" : "",
              item.has_marker ? "row-marker" : "",
              foundItemId === item.id ? "row-found" : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <div
                key={item.id}
                data-index={vi.index}
                ref={virtualizer.measureElement}
                className={cls}
                style={{
                  position: "absolute",
                  top: 0,
                  transform: `translateY(${vi.start}px)`,
                  width: "100%",
                  gridTemplateColumns: cols,
                }}
                onMouseDown={(e) => {
                  // Shift-клик не должен растягивать нативное выделение текста браузера.
                  if (e.shiftKey) e.preventDefault();
                }}
                onClick={(e) => handleRowClick(e, item, vi.index)}
              >
                <span className="cell-num">{item.line_idx + 1}</span>
                <span className="cell-kind">{kindLabel(item.kind, t)}</span>
                <span className="cell-tag" title={item.variable_name ?? undefined}>
                  {item.char_tag ?? item.variable_name ?? ""}
                </span>
                {isTranslate && (
                  <span className="cell-original" title={item.original?.text ?? undefined}>
                    {item.original?.text ?? ""}
                  </span>
                )}
                <div className="cell-editable" onClick={(e) => e.stopPropagation()}>
                  <EditableCell item={item} />
                </div>
                <span className={`cell-mod ${item.modified ? "on" : ""}`}>
                  {item.modified ? "●" : ""}
                </span>
                <button
                  className={`cell-marker ${item.has_marker ? "on" : ""}`}
                  aria-label={t("table.toggleMarkerAria")}
                  onClick={(e) => {
                    e.stopPropagation();
                    void session.toggleMarker(item.id);
                  }}
                >
                  {item.has_marker ? "⬤" : ""}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
