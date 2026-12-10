import { create } from "zustand";

export interface Toast {
  id: number;
  kind: "info" | "warning" | "error";
  text: string;
}

export interface ConfirmButton {
  id: string;
  label: string;
  variant?: "primary" | "danger" | "default";
}

export interface ConfirmOptions {
  title: string;
  message: string;
  buttons: ConfirmButton[];
}

interface ConfirmState extends ConfirmOptions {
  resolve: (id: string | null) => void;
}

interface UiState {
  toasts: Toast[];
  confirmState: ConfirmState | null;

  pushToast: (kind: Toast["kind"], text: string) => void;
  dismissToast: (id: number) => void;
  confirm: (opts: ConfirmOptions) => Promise<string | null>;
  resolveConfirm: (id: string | null) => void;
}

let toastSeq = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  toasts: [],
  confirmState: null,

  pushToast: (kind, text) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), 6000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  confirm: (opts) =>
    new Promise<string | null>((resolve) => {
      set({ confirmState: { ...opts, resolve } });
    }),
  resolveConfirm: (id) => {
    const st = get().confirmState;
    if (st) {
      st.resolve(id);
      set({ confirmState: null });
    }
  },
}));
