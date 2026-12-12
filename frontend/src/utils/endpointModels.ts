import type { ApiEndpointInfo, ApiProtocol } from "../api/types";

export const ENDPOINT_PRESETS: ReadonlyArray<{
  label: string;
  protocol: ApiProtocol;
  base_url: string;
  default_model: string;
}> = [
  {
    label: "Google Gemini",
    protocol: "gemini_native",
    base_url: "https://generativelanguage.googleapis.com/v1beta",
    default_model: "gemini-2.5-flash",
  },
  {
    label: "OpenRouter",
    protocol: "open_ai_compat",
    base_url: "https://openrouter.ai/api/v1",
    default_model: "anthropic/claude-sonnet-4",
  },
  {
    label: "Anthropic",
    protocol: "anthropic",
    base_url: "https://api.anthropic.com",
    default_model: "claude-sonnet-4-5",
  },
  {
    label: "OpenAI-compat",
    protocol: "open_ai_compat",
    base_url: "https://api.openai.com/v1",
    default_model: "gpt-4.1-mini",
  },
  {
    label: "LM Studio",
    protocol: "open_ai_compat",
    base_url: "http://127.0.0.1:1234/v1",
    default_model: "local-model",
  },
  {
    label: "Ollama",
    protocol: "open_ai_compat",
    base_url: "http://127.0.0.1:11434/v1",
    default_model: "local-model",
  },
];

export const SUGGESTED_MODELS_BY_PROTOCOL: Record<ApiProtocol, readonly string[]> = {
  gemini_native: [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
  ],
  anthropic: [
    "claude-sonnet-4-5",
    "claude-3-7-sonnet-latest",
    "claude-3-5-haiku-latest",
  ],
  open_ai_compat: [
    "gpt-4.1-mini",
    "gpt-4.1",
    "gpt-4o-mini",
    "deepseek-chat",
    "anthropic/claude-sonnet-4",
  ],
};

export function protocolShortLabel(protocol: ApiProtocol): string {
  switch (protocol) {
    case "gemini_native":
      return "Gemini";
    case "anthropic":
      return "Anthropic";
    case "open_ai_compat":
      return "OpenAI";
  }
}

export function isLocalEndpointUrl(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    return ["127.0.0.1", "localhost", "0.0.0.0", "[::1]"].includes(hostname);
  } catch {
    return false;
  }
}

/**
 * Возвращает дедуплицированный список моделей для селектора:
 * 1) если загружены живые модели с API — используем их (добавив текущую модель в начало, если её нет в списке);
 * 2) если живой список ещё не загружен — показываем текущую модель + популярные модели протокола,
 *    чтобы выбор был доступен сразу без ручного ввода.
 */
export function buildModelOptions(
  protocol: ApiProtocol,
  loadedModels: readonly string[] | undefined,
  currentModel?: string | null,
  fallbackDefault?: string | null,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (m: string | null | undefined) => {
    const trimmed = (m ?? "").trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };

  if (loadedModels && loadedModels.length > 0) {
    push(currentModel);
    push(fallbackDefault);
    for (const m of loadedModels) push(m);
    return out;
  }

  push(currentModel);
  push(fallbackDefault);
  for (const m of SUGGESTED_MODELS_BY_PROTOCOL[protocol] ?? []) push(m);
  return out;
}

export function canAutoFetchModels(ep: ApiEndpointInfo): boolean {
  return ep.key_present || isLocalEndpointUrl(ep.base_url);
}
