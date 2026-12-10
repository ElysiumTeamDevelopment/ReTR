import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "./ui";

function reset(): void {
  useUiStore.setState({
    toasts: [],
    confirmState: null,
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

  it("confirm resolves with null when dismissed", async () => {
    const promise = useUiStore.getState().confirm({
      title: "Exit",
      message: "Sure?",
      buttons: [{ id: "exit", label: "Exit" }],
    });
    useUiStore.getState().resolveConfirm(null);
    await expect(promise).resolves.toBeNull();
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
});
