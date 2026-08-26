import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { api, IpcError } from "./ipc";

describe("api ipc wrappers", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("doc_open sends snake_case args", async () => {
    invokeMock.mockResolvedValue({ doc_id: 1 });
    await api.docOpen("/a.rpy", "translate");
    expect(invokeMock).toHaveBeenCalledWith("doc_open", {
      path: "/a.rpy",
      mode_hint: "translate",
    });
  });

  it("doc_edit_item maps docId/itemId/text", async () => {
    invokeMock.mockResolvedValue({ warnings: [], item: {} });
    await api.docEditItem(3, 7, "hi");
    expect(invokeMock).toHaveBeenCalledWith("doc_edit_item", {
      doc_id: 3,
      item_id: 7,
      text: "hi",
    });
  });

  it("doc_search_next maps options", async () => {
    invokeMock.mockResolvedValue({ item_id: null });
    await api.docSearchNext(1, "q", true, false, 9);
    expect(invokeMock).toHaveBeenCalledWith("doc_search_next", {
      doc_id: 1,
      query: "q",
      regex: true,
      case_sensitive: false,
      from_item_id: 9,
    });
  });

  it("doc_save_all takes no args", async () => {
    invokeMock.mockResolvedValue([]);
    await api.docSaveAll();
    expect(invokeMock).toHaveBeenCalledWith("doc_save_all", undefined);
  });

  it("doc_delete_lines maps item ids array", async () => {
    invokeMock.mockResolvedValue({ deleted: 2 });
    await api.docDeleteLines(3, [7, 8]);
    expect(invokeMock).toHaveBeenCalledWith("doc_delete_lines", {
      doc_id: 3,
      item_ids: [7, 8],
    });
  });

  it("doc_set_markers maps item ids and set flag", async () => {
    invokeMock.mockResolvedValue({ changed: 2 });
    await api.docSetMarkers(3, [7, 8], true);
    expect(invokeMock).toHaveBeenCalledWith("doc_set_markers", {
      doc_id: 3,
      item_ids: [7, 8],
      set: true,
    });
  });

  it("ai_refine maps doc/item/instruction/provider/model/reasoning", async () => {
    invokeMock.mockResolvedValue({ suggestion: "x", warnings: [] });
    await api.aiRefine(3, 7, "fix it", "gemini", "gemini-2.0-flash", "low");
    expect(invokeMock).toHaveBeenCalledWith("ai_refine", {
      doc_id: 3,
      item_id: 7,
      instruction: "fix it",
      provider: "gemini",
      model: "gemini-2.0-flash",
      reasoning: "low",
    });
  });

  it("translate_batch maps doc/ids/languages", async () => {
    invokeMock.mockResolvedValue({ job_id: 4 });
    await api.translateBatch(3, [1, 2], "en", "ru");
    expect(invokeMock).toHaveBeenCalledWith("translate_batch", {
      doc_id: 3,
      item_ids: [1, 2],
      source: "en",
      target: "ru",
    });
  });

  it("translate_batch_cancel maps job_id", async () => {
    invokeMock.mockResolvedValue({});
    await api.translateBatchCancel(4);
    expect(invokeMock).toHaveBeenCalledWith("translate_batch_cancel", { job_id: 4 });
  });

  it("apikey commands map provider/key", async () => {
    invokeMock.mockResolvedValue({});
    await api.apiKeySet("gemini", "k");
    expect(invokeMock).toHaveBeenCalledWith("apikey_set", { provider: "gemini", key: "k" });
    invokeMock.mockResolvedValue({ present: true, masked_tail: "...abcd" });
    await api.apiKeyStatus("gemini");
    expect(invokeMock).toHaveBeenCalledWith("apikey_status", { provider: "gemini" });
    invokeMock.mockResolvedValue({});
    await api.apiKeyDelete("openai_compat");
    expect(invokeMock).toHaveBeenCalledWith("apikey_delete", { provider: "openai_compat" });
  });

  it("wraps backend {code,message} into IpcError", async () => {
    invokeMock.mockRejectedValue({ code: "E_NOT_FOUND", message: "no doc" });
    await expect(api.docGet(5)).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      message: "no doc",
    });
    await expect(api.docGet(5)).rejects.toBeInstanceOf(IpcError);
  });

  it("wraps unknown rejection as E_INTERNAL", async () => {
    invokeMock.mockRejectedValue(new Error("boom"));
    await expect(api.docGet(5)).rejects.toMatchObject({ code: "E_INTERNAL", message: "boom" });
  });
});
