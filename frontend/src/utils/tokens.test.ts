import { describe, expect, it } from "vitest";
import { computeWordDiff } from "./tokens";

describe("computeWordDiff", () => {
  it("computes word-level additions and deletions", () => {
    const diff = computeWordDiff("Привет, Сайори, как ты?", "Эй, Сайори, как дела?");
    expect(diff.some((c) => c.kind === "del" && c.text.includes("Привет"))).toBe(true);
    expect(diff.some((c) => c.kind === "add" && c.text.includes("Эй"))).toBe(true);
    expect(diff.some((c) => c.kind === "same" && c.text.includes("Сайори"))).toBe(true);
  });

  it("handles empty before text cleanly as a single add", () => {
    expect(computeWordDiff("", "Доброе утро!")).toEqual([{ kind: "add", text: "Доброе утро!" }]);
  });
});
