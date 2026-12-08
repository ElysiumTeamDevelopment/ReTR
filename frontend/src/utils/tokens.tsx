import type { ReactNode } from "react";

/** Подсвечивает интерполяции `[var]` и теги `{tag}` Ren'Py как компактные inline-чипы. */
const TOKEN_RE = /(\[[^[\]]+\]|\{[^{}]+\})/g;

export function renderRenpyTokens(text: string): ReactNode {
  if (!text) return null;
  const parts = text.split(TOKEN_RE);
  if (parts.length === 1) return text;
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("[") && part.endsWith("]")) {
      return (
        <span key={idx} className="tok tok-var">
          {part}
        </span>
      );
    }
    if (part.startsWith("{") && part.endsWith("}")) {
      return (
        <span key={idx} className="tok tok-tag">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export interface WordDiffChunk {
  kind: "same" | "del" | "add";
  text: string;
}

/** Лёгкий word-level LCS diff для компактного inline diff в ячейке перевода. */
export function computeWordDiff(before: string, after: string): WordDiffChunk[] {
  if (!before) return after ? [{ kind: "add", text: after }] : [];
  if (!after) return [{ kind: "del", text: before }];
  if (before === after) return [{ kind: "same", text: after }];

  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);

  // Защита от O(n*m) на сверхдлинных строках
  if (a.length * b.length > 6000) {
    return [
      { kind: "del", text: before },
      { kind: "add", text: after },
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const chunks: WordDiffChunk[] = [];
  const push = (kind: WordDiffChunk["kind"], text: string) => {
    const prev = chunks[chunks.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else chunks.push({ kind, text });
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push("del", a[i]);
      i++;
    } else {
      push("add", b[j]);
      j++;
    }
  }
  while (i < m) push("del", a[i++]);
  while (j < n) push("add", b[j++]);
  return chunks;
}
