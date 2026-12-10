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

type Step = 1 | 2;

const PROVIDER_MONOGRAM: Record<HarnessKind, { code: string; accent: string }> = {
  antigravity: { code: "AG", accent: "#7ea8d8" },
  codex: { code: "CX", accent: "#78b594" },
  claude_code: { code: "CC", accent: "#c7926f" },
  opencode: { code: "OC", accent: "#a695c9" },
  pi: { code: "π", accent: "#b8a36e" },
};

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

  const handleAddPreset = (kind: HarnessKind) => {
    const profile = makeNewHarnessProfile(kind, harnesses);
    void upsertHarness(profile, { silent: true });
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
      const firstReady =
        harnesses.find((h) => h.installed && h.auth_status === "authenticated") ??
        harnesses.find((h) => h.installed);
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

  return (
    <div className="settings-backdrop ob-backdrop" data-testid="onboarding-wizard">
      <section
        className="ob-shell"
        role="dialog"
        aria-modal="true"
        aria-label="Первоначальная настройка ReTR"
      >
        <header className="ob-hero">
          <div className="ob-hero-brand">
            <div className="ob-logo-halo">
              <RetrLogo variant={logoVariant} size={36} />
            </div>
            <div>
              <h2 className="ob-title">Добро пожаловать в ReTR</h2>
              <p className="ob-subtitle">
                Подключите локальные CLI-харнессы — каждый аккаунт полностью изолирован и не
                влияет на работу терминала
              </p>
            </div>
          </div>

          <div className="ob-stepper" aria-label="Шаги настройки">
            <button
              type="button"
              className={`ob-step ${step === 1 ? "active" : "done"}`}
              onClick={() => setStep(1)}
            >
              <span className="ob-step-num">1</span>
              <span>Провайдеры</span>
            </button>
            <span className="ob-step-line" aria-hidden="true" />
            <button
              type="button"
              className={`ob-step ${step === 2 ? "active" : ""}`}
              onClick={() => setStep(2)}
            >
              <span className="ob-step-num">2</span>
              <span>Аккаунты и старт</span>
            </button>
          </div>
        </header>

        <div className="ob-body">
          {step === 1 && (
            <div className="ob-stage">
              <div className="ob-stage-head">
                <div>
                  <div className="ob-stage-title">Выберите CLI-инструменты</div>
                  <div className="ob-stage-desc">
                    Нажмите «Добавить» на нужных провайдерах — можно добавить несколько аккаунтов
                    одного CLI. Неустановленные сохранятся до установки программы.
                  </div>
                </div>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  disabled={harnessesLoading}
                  onClick={() => void loadHarnesses()}
                >
                  {harnessesLoading ? "Сканирую…" : "↻ Найти CLI"}
                </button>
              </div>

              <div className="ob-provider-grid">
                {HARNESS_STATIC_PRESETS.map((p) => {
                  const live = presetForKind(p.kind, harnessPresets);
                  const count = harnesses.filter((h) => inferHarnessKind(h) === p.kind).length;
                  const mono = PROVIDER_MONOGRAM[p.kind];
                  return (
                    <div
                      key={p.kind}
                      className={`ob-provider-tile ${count > 0 ? "selected" : ""} ${live.installed ? "" : "missing"}`}
                      data-testid={`onboarding-preset-${p.kind}`}
                    >
                      <div className="ob-tile-top">
                        <span
                          className="ob-monogram"
                          style={{
                            borderColor: `color-mix(in srgb, ${mono.accent} 45%, transparent)`,
                            color: mono.accent,
                          }}
                        >
                          {mono.code}
                        </span>
                        <div className="ob-tile-meta">
                          <strong className="ob-tile-name">{p.default_name}</strong>
                          <span className="ob-tile-status">
                            <span
                              className={`ob-dot ${live.installed ? "ok" : "off"}`}
                              aria-hidden="true"
                            />
                            {live.installed
                              ? live.version
                                ? `Установлен · v${live.version}`
                                : "Установлен"
                              : "Не найден на ПК"}
                          </span>
                        </div>
                      </div>

                      <div className="ob-tile-desc">{p.desc}</div>

                      <div className="ob-tile-foot">
                        {count > 0 ? (
                          <span className="ob-count-pill">
                            {count === 1 ? "1 подключение" : `${count} подключ.`}
                          </span>
                        ) : (
                          <span className="hud-mono ob-bin-hint">{p.default_binary}</span>
                        )}
                        <button
                          type="button"
                          className={`m3-btn ${count > 0 ? "ghost" : "tonal"} sm`}
                          onClick={() => handleAddPreset(p.kind)}
                          data-testid={`onboarding-add-${p.kind}`}
                        >
                          <IconPlus size={12} /> {count > 0 ? "Ещё" : "Добавить"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="ob-tray">
                <div className="ob-tray-head">
                  <span>Подключения ReTR ({harnesses.length})</span>
                  <button
                    type="button"
                    className="ob-link-btn"
                    onClick={() => void handleFinish(true)}
                    data-testid="onboarding-api-instead-btn"
                  >
                    Работаете по API-ключу (Gemini / OpenRouter / Ollama)? Настроить API →
                  </button>
                </div>

                {harnesses.length === 0 ? (
                  <div className="ob-tray-empty">
                    Пока пусто — выберите провайдеры выше или пропустите, чтобы настроить позже.
                  </div>
                ) : (
                  <div className="ob-tray-chips">
                    {harnesses.map((h) => {
                      const kind = inferHarnessKind(h);
                      const mono = PROVIDER_MONOGRAM[kind];
                      return (
                        <span
                          key={h.id}
                          className={`ob-conn-chip ${h.installed ? "" : "unavailable"}`}
                          data-testid={`onboarding-added-${h.id}`}
                        >
                          <span className="ob-chip-code" style={{ color: mono.accent }}>
                            {mono.code}
                          </span>
                          <span>{h.name}</span>
                          {!h.installed && <span className="ob-chip-warn">нет CLI</span>}
                          <button
                            type="button"
                            className="ctx-chip-x"
                            title="Убрать подключение"
                            onClick={() => void deleteHarness(h.id, true)}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="ob-stage">
              <div className="ob-stage-head">
                <div>
                  <div className="ob-stage-title">Настройте названия и войдите в аккаунты</div>
                  <div className="ob-stage-desc">
                    Каждый профиль хранит авторизацию и историю строго отдельно в папке ReTR —
                    вход в разные аккаунты не перезаписывает друг друга и системный CLI.
                  </div>
                </div>
              </div>

              {harnesses.length === 0 ? (
                <div className="ob-empty-card">
                  <strong>Подключения CLI не выбраны</strong>
                  <p className="hud-muted">
                    Вы можете вернуться на шаг 1 и добавить харнессы, либо сразу начать работу и
                    настроить API Endpoints в Настройках.
                  </p>
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    onClick={() => setStep(1)}
                  >
                    ← Выбрать провайдеры
                  </button>
                </div>
              ) : (
                <div className="ob-account-list">
                  {harnesses.map((h) => {
                    const kind = inferHarnessKind(h);
                    const mono = PROVIDER_MONOGRAM[kind];
                    const authUi = harnessAuthState[h.id];
                    const badge = h.installed
                      ? authStatusBadge(h.auth_status)
                      : { label: "✕ Не установлен", cls: "err" as const };
                    const isActive = activeHarnessId === h.id;

                    return (
                      <div
                        key={h.id}
                        className={`ob-account-card ${isActive ? "active" : ""} ${h.installed ? "" : "unavailable"}`}
                        data-testid={`onboarding-account-card-${h.id}`}
                      >
                        <div className="ob-acc-head">
                          <span
                            className="ob-monogram sm"
                            style={{
                              borderColor: `color-mix(in srgb, ${mono.accent} 45%, transparent)`,
                              color: mono.accent,
                            }}
                          >
                            {mono.code}
                          </span>
                          <input
                            className="m3-input ob-name-input"
                            value={nameDrafts[h.id] ?? h.name}
                            onChange={(e) =>
                              setNameDrafts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            onBlur={() => void commitNameIfChanged(h)}
                            aria-label={`Название подключения ${h.id}`}
                            data-testid={`onboarding-name-${h.id}`}
                          />
                          {h.installed && (
                            <button
                              type="button"
                              className={`badge ${isActive ? "ok" : ""}`}
                              onClick={() => void setActiveHarness(isActive ? null : h.id)}
                              title="Использовать по умолчанию"
                            >
                              {isActive ? "★ Основной" : "Сделать основным"}
                            </button>
                          )}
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
                          <div className="ob-acc-body">
                            <div className="ob-acc-info">
                              <div className="ob-acc-primary">
                                {h.auth_status === "authenticated"
                                  ? (h.auth_account ?? "Аккаунт подключён")
                                  : "Аккаунт не подключён"}
                              </div>
                              <div className="ob-acc-sub">
                                {h.auth_detail
                                  ? h.auth_detail
                                  : "Изолированное хранилище профиля ReTR"}
                              </div>
                            </div>

                            <div className="ob-acc-actions">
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
                                title="Проверить статус авторизации"
                              >
                                ↻
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="harness-unavail-note">
                            Программа не найдена на ПК (
                            {h.install_hint || presetForKind(kind).install_hint}). Подключение
                            останется в списке как нерабочее и оживёт после установки.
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
        </div>

        <footer className="ob-footer">
          <button
            type="button"
            className="m3-btn ghost sm"
            onClick={() => void handleSkip()}
            data-testid="onboarding-skip-btn"
          >
            Настроить позже
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            {step === 2 && (
              <button
                type="button"
                className="m3-btn ghost sm"
                onClick={() => setStep(1)}
              >
                ← Назад
              </button>
            )}
            {step === 1 ? (
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={() => setStep(2)}
                data-testid="onboarding-next-btn"
              >
                {harnesses.length > 0 ? "Настроить аккаунты →" : "Далее →"}
              </button>
            ) : (
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={() => void handleFinish(false)}
                data-testid="onboarding-finish-btn"
              >
                Начать работу →
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
