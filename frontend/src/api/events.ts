/** Слушатели событий Rust → фронт (ARCH §5.6). */

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  DocMetaPayload,
  JobFinishedPayload,
  JobItemUpdatedPayload,
  JobProgressPayload,
  NetStatusPayload,
} from "./types";

export function onDocMeta(cb: (payload: DocMetaPayload) => void): Promise<UnlistenFn> {
  return listen<DocMetaPayload>("app://doc_meta", (event) => cb(event.payload));
}

export function onExitRequested(cb: () => void): Promise<UnlistenFn> {
  return listen("app://exit_requested", () => cb());
}

export function onJobProgress(cb: (payload: JobProgressPayload) => void): Promise<UnlistenFn> {
  return listen<JobProgressPayload>("job://progress", (event) => cb(event.payload));
}

export function onJobFinished(cb: (payload: JobFinishedPayload) => void): Promise<UnlistenFn> {
  return listen<JobFinishedPayload>("job://finished", (event) => cb(event.payload));
}

export function onJobItemUpdated(
  cb: (payload: JobItemUpdatedPayload) => void,
): Promise<UnlistenFn> {
  return listen<JobItemUpdatedPayload>("job://item_updated", (event) => cb(event.payload));
}

export function onNetStatus(cb: (payload: NetStatusPayload) => void): Promise<UnlistenFn> {
  return listen<NetStatusPayload>("app://net_status", (event) => cb(event.payload));
}
