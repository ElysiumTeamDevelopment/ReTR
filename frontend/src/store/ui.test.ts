import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "./ui";

function reset(): void {
  useUiStore.setState({
    leftPanel: "search",
    toasts: [],
    confirmState: null,
    modeSelect: null,
    insertLineOpen: false,
    settingsOpen: false,
    welcomeOpen: false,
    exitPromptOpen: false,
    search: {
      query: "",
      replacement: "",
      regex: false,
      case_sensitive: false,
      found_item_id: null,
    },
    focusRequest: null,
  });
}

describe("ui store", () => {
  beforeEach(reset);

  it("confirm resolves with chosen button id", async () => {
    const promise = useUiStore.getState().confirm({
      title: "T",
      message: "M",
      buttons: [
        { id: "save", label: "Save" },
        { id: "cancel", label: "Cancel" },
      ],
    });
    expect(useUiStore.getState().confirmState).not.toBeNull();
    useUiStore.getState().resolveConfirm("save");
    await expect(promise).resolves.toBe("save");
    expect(useUiStore.getState().confirmState).toBeNull();
  });

  it("pushToast/dismissToast manage toast list", () => {
    useUiStore.getState().pushToast("error", "boom");
    const toasts = useUiStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ kind: "error", text: "boom" });
    useUiStore.getState().dismissToast(toasts[0].id);
    expect(useUiStore.getState().toasts).toHaveLength(0);
  });

  it("setSearch merges patch", () => {
    useUiStore.getState().setSearch({ query: "abc", regex: true });
    expect(useUiStore.getState().search).toMatchObject({
      query: "abc",
      regex: true,
      case_sensitive: false,
    });
  });

  it("requestFocus increments seq", () => {
    useUiStore.getState().requestFocus(7);
    const first = useUiStore.getState().focusRequest;
    expect(first).toMatchObject({ item_id: 7 });
    useUiStore.getState().requestFocus(8);
    const second = useUiStore.getState().focusRequest;
    expect(second?.item_id).toBe(8);
    expect(second?.seq).toBeGreaterThan(first?.seq ?? 0);
  });
});
