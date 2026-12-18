import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { EntryRow } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { EntryRowItem } from "./EntryRowItem";

function makeEntry(overrides: Partial<EntryRow> = {}): EntryRow {
  return {
    id: 201,
    file_id: 1,
    order_index: 0,
    tl_id: "line_201",
    block_kind: "dialogue",
    scene_label: "start",
    speaker_tag: "m",
    original_text: "Hello [player]!",
    current_text: "Привет, [player]!",
    rev: 2,
    context: null,
    review_status: "draft",
    qa_status: "ok",
    qa_issues: [],
    bookmarked: false,
    updated_at: 0,
    pending_staged: [],
    ...overrides,
  };
}

beforeEach(() => {
  useRetrStore.setState({
    drafts: {},
    candidateIndex: {},
    inlineEditEntryId: null,
    inlineEditBusy: false,
  });
});

describe("EntryRowItem QA and stale guards", () => {
  it("BUG-002: disables accept buttons for a stale staged candidate", () => {
    const entry = makeEntry({
      pending_staged: [
        {
          id: 901,
          entry_id: 201,
          run_id: null,
          proposed_text: "Устаревшее предложение",
          reason: "old",
          base_rev: 1,
          is_stale: true,
          qa_status: "ok",
          qa_issues: [],
          state: "pending",
          created_at: 1,
        },
      ],
    });
    render(<EntryRowItem entry={entry} showStageStrip={false} isSelected={false} />);
    expect(screen.getByTestId("staged-stale-201")).toBeInTheDocument();
    expect(screen.getByTestId("accept-draft-201")).toBeDisabled();
    expect(screen.getByTestId("accept-approve-201")).toBeDisabled();
  });

  it("BUG-009: offers manual review instead of one-click suppression for QA errors", () => {
    const entry = makeEntry({
      qa_status: "error",
      qa_issues: [
        { code: "QA_VAR_MISMATCH", severity: "error", message: "Variable mismatch" },
        { code: "QA_UNTRANSLATED", severity: "warning", message: "Same as original" },
      ],
    });
    render(<EntryRowItem entry={entry} showStageStrip={false} isSelected={false} />);
    expect(screen.getByTestId("qa-human-review-201")).toBeInTheDocument();
    expect(screen.queryByTitle("Игнорировать это QA-замечание для текущей ревизии")).toBeNull();
    expect(
      screen.getByTitle("Игнорировать это QA-предупреждение для текущей ревизии"),
    ).toBeInTheDocument();
  });
});
