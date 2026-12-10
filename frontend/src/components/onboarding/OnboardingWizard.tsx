import { useEffect, useState } from "react";
import type { HarnessDetectedInfo, HarnessKind } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import {
  authStatusBadge,
  HARNESS_STATIC_PRESETS,
  inferHarnessKind,
  makeNewHarnessProfile,
  presetForKind,
} from "../../utils/harnessPresets";
import { DEFAULT_LOGO_VARIANT, RetrLogo } from "../brand/RetrLogo";
import { IconPlus, IconTrash } from "../common/Icons";

type Step = 1 | 2 | 3;

export function OnboardingWizard() {
  const open = useRetrStore((s) => s.onboardingOpen);
  const setOpen = useRetrStore((s) => s.setOnboardingOpen);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);

  const harnesses = useRetrStore((s) => s.harnesses);
  const harnessPresets = useRetrStore((s) => s.harnessPresets);
  const activeHarnessId = useRetrStore((s) => s.activeHarnessId);
  const harnessesLoading = useRetrStore((s) => s.harnessesLoading);
  const harnessAuthState = useRetrStore((s) => s.harnessAuthState);
  const loadHarnesses = useRetrStore((s) => s.loadHarnesses);
  const upsertHarness = useRetrStore((s) => s.upsertHarness);
  const deleteHarness = useRetrStore((s) => s.deleteHarness);
  const setActiveHarness = useRetrStore((s) => s.setActiveHarness);
  const loginHarness = useRetrStore((s) => s.loginHarness);
  const cancelHarnessLogin = useRetrStore((s) => s.cancelHarnessLogin);
  const checkHarnessAuth = useRetrStore((s) => s.checkHarnessAuth);

  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);

  const [step, setStep] = useState<Step>(1);
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  const [busyAdd, setBusyAdd] = useState<HarnessKind | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    void loadHarnesses();
  }, [open, loadHarnesses]);

  useEffect(() => {
    if (!open) return;
    setNameDrafts((prev) => {
      const next = { ...prev };
      for (const h of harnesses) {
        if (next[h.id] === undefined) {
          next[h.id] = h.name;
        }
      }
      return next;
    });
  }, [open, harnesses]);

  if (!open) return null;

  const logoVariant = settings?.logo_variant || DEFAULT_LOGO_VARIANT;

  const handleAddPreset = async (kind: HarnessKind) => {
    setBusyAdd(kind);
    try {
      const profile = makeNewHarnessProfile(kind, harnesses);
      await upsertHarness(profile, { silent: true });
    } finally {
      setBusyAdd(null);
    }
  };

  const commitNameIfChanged = async (h: HarnessDetectedInfo) => {
    const nextName = (nameDrafts[h.id] ?? h.name).trim();
    if (!nextName || nextName === h.name) return;
    await upsertHarness(
      {
        id: h.id,
        name: nextName,
        kind: inferHarnessKind(h),
        driver_kind: h.driver_kind,
        binary_override: h.binary_override,
        default_model: h.default_model,
        reasoning: h.reasoning,
        extra_args: h.extra_args,
        strict_isolation: h.strict_isolation,
      },
      { silent: true },
    );
  };

  const handleFinish = async (openApiSettings = false) => {
    for (const h of harnesses) {
      await commitNameIfChanged(h);
    }
    if (!activeHarnessId) {
      const firstReady = harnesses.find((h) => h.installed);
      if (firstReady) {
        await setActiveHarness(firstReady.id);
      }
    }
    await setPatch({ onboarding_completed: true });
    setOpen(false);
    if (openApiSettings) {
      setSettingsOpen(true);
    }
  };

  const handleSkip = async () => {
    await setPatch({ onboarding_completed: true });
    setOpen(false);
  };

  const installedHarnesses = harnesses.filter((h) => h.installed);

  return (
    <div className="settings-backdrop" data-testid="onboarding-wizard">
      <section
        className="onboarding-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Первоначальная настройка ReTR"
      >
        <header className="onboarding-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <RetrLogo variant={logoVariant} size={28} />
            <div>
              <strong style={{ fontSize: 15 }}>Первоначальная настройка ReTR</strong>
              <div className="hud-muted">
                Выберите внешние CLI-харнессы и настройте изолированные аккаунты
              </div>
            </div>
          </div>
          <div className="onboarding-steps" aria-label="Шаги настройки">
            {([1, 2, 3] as const).map((n) => (
              <span
                key={n}
                className={`onboarding-step-pill ${step === n ? "active" : step > n ? "done" : ""}`}
              >
                {n}. {n === 1 ? "Провайдеры" : n === 2 ? "Аккаунты" : "Готово"}
              </span>
            ))}
          </div>
        </header>

        <div className="onboarding-body">
          {step === 1 && (
            <div className="onboarding-section">
              <div className="hud-row">
                <div>
                  <strong>Шаг 1. Выберите CLI-харнессы для ReTR</strong>
                  <div className="hud-muted">
                    Можно добавить несколько подключений одного провайдера (для разных аккаунтов).
                    Если программа ещё не установлена, подключение сохранится как нерабочее и
                    оживёт после установки CLI.
                  </div>
                </div>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  disabled={harnessesLoading}
                  onClick={() => void loadHarnesses()}
                >
                  {harnessesLoading ? "Поиск…" : "↻ Найти CLI"}
                </button>
              </div>

              <div className="onboarding-preset-grid">
                {HARNESS_STATIC_PRESETS.map((p) => {
                  const live = presetForKind(p.kind, harnessPresets);
                  const count = harnesses.filter((h) => inferHarnessKind(h) === p.kind).length;
                  return (
                    <div
                      key={p.kind}
                      className={`onboarding-preset-card ${live.installed ? "" : "muted"}`}
                      data-testid={`onboarding-preset-${p.kind}`}
                    >
                      <div className="hud-row">
                        <strong>{p.default_name}</strong>
                        <span className={`badge ${live.installed ? "ok" : "warn"}`}>
                          {live.installed
                            ? live.version
                              ? `v${live.version}`
                              : "Установлен"
                            : "Не найден"}
                        </span>
                      </div>
                      <div className="hud-muted" style={{ fontSize: 11.5 }}>
                        {p.desc}
                      </div>
                      <div className="hud-row" style={{ marginTop: "auto" }}>
                        <span className="hud-mono" style={{ fontSize: 10.5, opacity: 0.8 }}>
                          {count > 0 ? `Добавлено: ${count}` : p.default_binary}
                        </span>
                        <button
                          type="button"
                          className="m3-btn tonal sm"
                          disabled={busyAdd === p.kind}
                          onClick={() => void handleAddPreset(p.kind)}
                          data-testid={`onboarding-add-${p.kind}`}
                        >
                          <IconPlus size={12} /> {count > 0 ? "Ещё аккаунт" : "Добавить"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {harnesses.length > 0 && (
                <div className="onboarding-added-list">
                  <div className="set-section-title">
                    Добавленные подключения ({harnesses.length})
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {harnesses.map((h) => (
                      <span
                        key={h.id}
                        className={`onboarding-chip ${h.installed ? "" : "unavailable"}`}
                        data-testid={`onboarding-added-${h.id}`}
                      >
                        <span>{h.name}</span>
                        {!h.installed && <span className="hud-muted">(не найден)</span>}
                        <button
                          type="button"
                          className="ctx-chip-x"
                          title="Убрать подключение"
                          onClick={() => void deleteHarness(h.id, true)}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="bible-card">
                <div className="hud-row">
                  <div>
                    <strong>Полная изоляция от системных CLI</strong>
                    <div className="hud-muted">
                      Каждый добавленный харнесс получает отдельную папку профиля ReTR и не
                      затрагивает ваши обычные сессии или аккаунты в терминале. Если вы работаете
                      только по API-ключам (Gemini / OpenRouter / Ollama), нажмите «Настроить API».
                    </div>
                  </div>
                  <button
                    type="button"
                    className="m3-btn ghost sm"
                    style={{ flexShrink: 0 }}
                    onClick={() => void handleFinish(true)}
                    data-testid="onboarding-api-instead-btn"
                  >
                    Настроить API →
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="onboarding-section">
              <div>
                <strong>Шаг 2. Назовите подключения и войдите в аккаунты</strong>
                <div className="hud-muted">
                  Дайте понятные имена подключениям (например, «Codex — личный» и «Codex —
                  запасной») и войдите в изолированные профили. Этот шаг можно пропустить и войти
                  позже в Настройках.
                </div>
              </div>

              {harnesses.length === 0 ? (
                <div className="hud-muted">
                  Вы не добавили ни одного CLI-харнесса — вернитесь на шаг 1 или продолжите, чтобы
                  использовать API Endpoints.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {harnesses.map((h) => {
                    const authUi = harnessAuthState[h.id];
                    const badge = h.installed
                      ? authStatusBadge(h.auth_status)
                      : { label: "✕ Не установлен", cls: "err" as const };
                    return (
                      <div
                        key={h.id}
                        className={`harness-card ${h.installed ? "" : "unavailable"}`}
                        data-testid={`onboarding-account-card-${h.id}`}
                      >
                        <div className="hud-row" style={{ gap: 8 }}>
                          <input
                            className="m3-input"
                            style={{ flex: 1, minWidth: 180 }}
                            value={nameDrafts[h.id] ?? h.name}
                            onChange={(e) =>
                              setNameDrafts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            onBlur={() => void commitNameIfChanged(h)}
                            aria-label={`Название подключения ${h.id}`}
                            data-testid={`onboarding-name-${h.id}`}
                          />
                          <span className={`badge ${badge.cls}`}>{badge.label}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Удалить подключение"
                            onClick={() => void deleteHarness(h.id, true)}
                          >
                            <IconTrash size={13} />
                          </button>
                        </div>

                        {h.installed ? (
                          <div className="harness-auth-row">
                            <span className="hud-muted" style={{ fontSize: 11 }}>
                              {h.auth_account
                                ? `Аккаунт: ${h.auth_account}`
                                : "Изолированный профиль ReTR"}
                            </span>
                            <div style={{ display: "inline-flex", gap: 6 }}>
                              {authUi?.running ? (
                                <button
                                  type="button"
                                  className="m3-btn danger sm"
                                  onClick={() => void cancelHarnessLogin(h.id)}
                                >
                                  Отменить
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={`m3-btn ${h.auth_status === "authenticated" ? "ghost" : "primary"} sm`}
                                  onClick={() => void loginHarness(h.id)}
                                  data-testid={`onboarding-login-${h.id}`}
                                >
                                  {h.auth_status === "authenticated"
                                    ? "Сменить аккаунт"
                                    : "Войти в аккаунт"}
                                </button>
                              )}
                              <button
                                type="button"
                                className="m3-btn ghost sm"
                                onClick={() => void checkHarnessAuth(h.id)}
                                title="Проверить статус входа"
                              >
                                ↻
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="harness-unavail-note">
                            CLI не найден на ПК ({h.install_hint || presetForKind(inferHarnessKind(h)).install_hint}). Подключение останется в списке и заработает после установки.
                          </div>
                        )}

                        {authUi && (authUi.message || authUi.error || authUi.url) && (
                          <div className={authUi.error ? "ep-status-err" : "ep-status-ok"}>
                            <div>{authUi.error ?? authUi.message}</div>
                            {authUi.url && (
                              <a
                                href={authUi.url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: "var(--primary)", wordBreak: "break-all" }}
                              >
                                {authUi.url}
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="onboarding-section">
              <div>
                <strong>Шаг 3. Всё готово к работе</strong>
                <div className="hud-muted">
                  Выберите основной CLI-харнесс по умолчанию (его всегда можно переключить в
                  нижней панели чата или в Настройках).
                </div>
              </div>

              {installedHarnesses.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {installedHarnesses.map((h) => {
                    const isActive = activeHarnessId === h.id;
                    const badge = authStatusBadge(h.auth_status);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        className={`theme-opt ${isActive ? "active" : ""}`}
                        style={{ justifyContent: "space-between", width: "100%" }}
                        onClick={() => void setActiveHarness(h.id)}
                      >
                        <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                          <strong>{nameDrafts[h.id] ?? h.name}</strong>
                          <span className={`badge ${badge.cls}`}>{badge.label}</span>
                        </span>
                        <span className="hud-muted">{isActive ? "✓ Выбран" : "Выбрать"}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="bible-card">
                  <div className="hud-muted">
                    Активных установленных CLI-харнессов пока нет — вы сможете добавить API
                    Endpoints или CLI-подключения в любой момент через Настройки (⚙).
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="onboarding-footer">
          <button
            type="button"
            className="m3-btn ghost sm"
            onClick={() => void handleSkip()}
            data-testid="onboarding-skip-btn"
          >
            Пропустить
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            {step > 1 && (
              <button
                type="button"
                className="m3-btn ghost sm"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              >
                ← Назад
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={async () => {
                  if (step === 2) {
                    for (const h of harnesses) {
                      await commitNameIfChanged(h);
                    }
                  }
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                data-testid="onboarding-next-btn"
              >
                Далее →
              </button>
            ) : (
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={() => void handleFinish(false)}
                data-testid="onboarding-finish-btn"
              >
                Начать работу
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
