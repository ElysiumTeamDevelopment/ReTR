import { describe, expect, it } from "vitest";
import { extractVars, varsChanged } from "./vars";

describe("vars", () => {
  it("extracts [...] variables in order", () => {
    expect(extractVars("Hi [name], welcome to [place]!")).toEqual(["[name]", "[place]"]);
    expect(extractVars("no vars")).toEqual([]);
    expect(extractVars("[a][b]")).toEqual(["[a]", "[b]"]);
  });

  it("detects unchanged variable sets", () => {
    expect(varsChanged("Hello [name]", "Привет, [name]")).toBe(false);
    expect(varsChanged("[a] and [b]", "[b] then [a]")).toBe(false);
  });

  it("detects changed variable sets", () => {
    expect(varsChanged("Hello [name]", "Hello [nam]")).toBe(true);
    expect(varsChanged("Hello [name]", "Hello")).toBe(true);
    expect(varsChanged("Hello", "Hello [name]")).toBe(true);
  });
});
