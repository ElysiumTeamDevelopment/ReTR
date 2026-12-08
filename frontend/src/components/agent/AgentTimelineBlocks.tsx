import type { StreamBlock } from "../../store/retr";
import { MarkdownMessage } from "./MarkdownMessage";

interface ToolItem {
  id?: string;
  name: string;
  ok?: boolean;
  summary?: string;
}

type RenderSegment =
  | { kind: "text"; text: string }
  | { kind: "tools"; tools: ToolItem[] };

/**
 * Разбирает `tool_calls_json` сообщения агента в хронологические сегменты.
 * Поддерживает и новый v2-формат (`{ version: 2, blocks: [...] }` с перемежающимися
 * текстом и действиями), и старый v1-формат (плоский массив tool_calls).
 */
export function parseMessageSegments(
  content: string,
  toolCallsJson: string | null,
): RenderSegment[] {
  if (toolCallsJson) {
    try {
      const parsed = JSON.parse(toolCallsJson);
      if (parsed && typeof parsed === "object" && parsed.version === 2 && Array.isArray(parsed.blocks)) {
        return groupStreamBlocks(parsed.blocks as StreamBlock[]);
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        const segs: RenderSegment[] = [{ kind: "tools", tools: parsed as ToolItem[] }];
        if (content.trim()) segs.push({ kind: "text", text: content });
        return segs;
      }
    } catch {
      // fallback below
    }
  }
  return content.trim() ? [{ kind: "text", text: content }] : [];
}

/**
 * Группирует соседние `tool`-блоки в аккуратную полосу, сохраняя их точное место
 * между текстовыми ответами агента.
 */
export function groupStreamBlocks(blocks: StreamBlock[]): RenderSegment[] {
  const segs: RenderSegment[] = [];
  for (const b of blocks) {
    if (b.type === "text") {
      if (!b.text) continue;
      const last = segs[segs.length - 1];
      if (last && last.kind === "text") {
        last.text += b.text;
      } else {
        segs.push({ kind: "text", text: b.text });
      }
    } else if (b.type === "tool") {
      const last = segs[segs.length - 1];
      if (last && last.kind === "tools") {
        last.tools.push(b);
      } else {
        segs.push({ kind: "tools", tools: [b] });
      }
    }
  }
  return segs;
}

interface AgentTimelineProps {
  segments: RenderSegment[];
  compact?: boolean;
  streamingFallback?: string;
}

export function AgentTimeline({
  segments,
  compact = false,
  streamingFallback,
}: AgentTimelineProps) {
  if (segments.length === 0 && streamingFallback) {
    return (
      <div className={`agent-text ${compact ? "compact" : ""}`} style={{ opacity: 0.72 }}>
        {streamingFallback}
      </div>
    );
  }

  return (
    <div className="agent-timeline">
      {segments.map((seg, idx) =>
        seg.kind === "tools" ? (
          <div key={`t-${idx}`} className="tool-strip">
            {seg.tools.map((t, ti) => (
              <span
                key={t.id ?? `${idx}-${ti}`}
                className={`tool-chip ${t.ok === false ? "err" : t.ok === undefined ? "running" : ""}`}
                title={t.summary ?? t.name}
              >
                <span className="ok-mark">
                  {t.ok === undefined ? "…" : t.ok ? "✓" : "✕"}
                </span>
                <span className="tool-chip-name">{t.name}</span>
                {!compact && t.summary ? (
                  <span className="tool-chip-sum">· {t.summary}</span>
                ) : null}
              </span>
            ))}
          </div>
        ) : (
          <div key={`m-${idx}`} className={`agent-text ${compact ? "compact" : ""}`}>
            <MarkdownMessage content={seg.text} compact={compact} />
          </div>
        ),
      )}
    </div>
  );
}
