/** Слушатели событий Rust → фронт. */

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AgentEvent,
  DocMetaPayload,
  HarnessAuthEvent,
  JobFinishedPayload,
  JobProgressPayload,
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

export function onAgentEvent(cb: (payload: AgentEvent) => void): Promise<UnlistenFn> {
  return listen<AgentEvent>("agent://event", (event) => cb(event.payload));
}

export function onHarnessAuthEvent(
  cb: (payload: HarnessAuthEvent) => void,
): Promise<UnlistenFn> {
  return listen<HarnessAuthEvent>("harness://auth-event", (event) => cb(event.payload));
}
