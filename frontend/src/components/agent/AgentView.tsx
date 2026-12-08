import { useState } from "react";
import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { DEFAULT_LOGO_VARIANT, RetrLogo } from "../brand/RetrLogo";
import { IconBook, IconCheck, IconFolder, IconHistory, IconSync } from "../common/Icons";

export function AgentView() {
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const preparePrompt = useRetrStore((s) => s.preparePrompt);
  const stagedPreview = useRetrStore((s) => s.stagedPreview);
  const activityFeed = useRetrStore((s) => s.activityFeed);
  const inspectFolderForOpen = useRetrStore((s) => s.inspectFolderForOpen);
  const dismissPreparePrompt = useRetrStore((s) => s.dismissPreparePrompt);
  const prepareProject = useRetrStore((s) => s.prepareProject);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setFilterPreset = useRetrStore((s) => s.setFilterPreset);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const acceptScope = useRetrStore((s) => s.acceptScope);
  const rejectScope = useRetrStore((s) => s.rejectScope);
  const rollbackCheckpoint = useRetrStore((s) => s.rollbackCheckpoint);
  const exportTl = useRetrStore((s) => s.exportTl);
  const runQuickCommand = useRetrStore((s) => s.runQuickCommand);

  const logoVariant = useSettingsStore((s) => s.settings?.logo_variant ?? DEFAULT_LOGO_VARIANT);

  const [promptLang, setPromptLang] = useState("russian");
  const [composerText, setComposerText] = useState("");

  const handlePickFolder = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

  const handleSend = async () => {
    const text = composerText.trim();
    if (!text) return;
    setComposerText("");
    await runQuickCommand(text);
  };

  const ov = project?.overview;
  const prepPct =
    preparing && preparing.total > 0
      ? Math.min(100, Math.round((preparing.done / preparing.total) * 100))
      : 0;

  return (
    <main className="agent-main">
      <div className="agent-scroll">
        {/* Inline language confirmation when opening a brand new game folder */}
        {preparePrompt && (
          <div className="prep-prompt-bar">
            <div className="agent-card-head">
              <strong>Подготовка проекта «{preparePrompt.name}»</strong>
              <span className="hud-muted">{preparePrompt.game_root}</span>
            </div>
            <div className="hud-muted">
              Готовых файлов в <code>game/tl/</code> не найдено. ReTR распакует скрипты из{" "}
              <code>.rpa</code> в изолированный кэш <code>.retr/cache/</code>, сгенерирует{" "}
              <code>game/tl/&lt;lang&gt;/*.rpy</code> из AST и создаст проектную БД.
            </div>
            <div className="prep-prompt-row">
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <span>Целевой язык tl:</span>
                <input
                  className="m3-input"
                  style={{ width: 130 }}
                  value={promptLang}
                  onChange={(e) => setPromptLang(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="m3-btn primary"
                onClick={() =>
                  void prepareProject(
                    preparePrompt.game_root,
                    promptLang.trim() || preparePrompt.recommended_lang,
                    false,
                  )
                }
              >
                Сгенерировать tl и открыть
              </button>
              <button type="button" className="m3-btn ghost" onClick={dismissPreparePrompt}>
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* Active background preparation progress */}
        {preparing && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="badge staged">Подготовка</span>
                <span>tl/{preparing.targetLang}</span>
              </div>
              <span className="hud-mono">
                {preparing.done}/{Math.max(preparing.total, 1)} ({prepPct}%)
              </span>
            </div>
            <div className="mini-bar">
              <span style={{ width: `${prepPct}%` }} />
            </div>
            {preparing.message && <div className="hud-muted">{preparing.message}</div>}
          </div>
        )}

        {/* Empty welcome hero when no project is open */}
        {!project && !preparing && !preparePrompt && (
          <div className="empty-hero">
            <div className="empty-hero-head">
              <RetrLogo variant={logoVariant} size={34} />
              <div>
                <h2>ReTR — ITE для Ren&apos;Py</h2>
                <div className="hud-muted">tl-конвейер из AST · SQLite WAL · Review/Merge · QA</div>
              </div>
            </div>
            <p>
              Откройте папку визуальной новеллы или мода (<code>game/</code>). ReTR аккуратно
              соберёт переводы в <code>game/tl/&lt;lang&gt;/</code>, сохраняя папку игры чистой,
              извлечёт ремарки и персонажей в Библию и откроет рабочее пространство.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="m3-btn primary"
                onClick={() => void handlePickFolder()}
              >
                <IconFolder size={13} /> Открыть папку игры / мода
              </button>
            </div>
          </div>
        )}

        {/* Active project overview card */}
        {project && ov && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span>{project.name}</span>
                <span className="badge primary">tl/{project.target_lang}</span>
                {ov.dirty_files_count > 0 && (
                  <span className="badge warn">не синхронизировано: {ov.dirty_files_count}</span>
                )}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="m3-btn primary sm"
                  onClick={() => setUiMode("workbench")}
                >
                  Открыть Workbench
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => setBibleDrawerOpen(true)}
                >
                  <IconBook size={12} /> Библия
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void exportTl(false)}
                >
                  <IconSync size={12} /> Sync tl/
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void prepareProject(project.game_root, project.target_lang, false)}
                >
                  Обновить из .rpyc
                </button>
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat-tile">
                <span className="stat-label">Всего строк</span>
                <span className="stat-val">{ov.total_entries}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">Draft / Approved</span>
                <span className="stat-val">
                  {ov.draft_count} / {ov.approved_count}
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">В буфере (Staged)</span>
                <span className="stat-val" style={{ color: ov.pending_staged_count > 0 ? "var(--tertiary)" : undefined }}>
                  +{ov.pending_staged_count}
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">QA Err / Warn</span>
                <span
                  className="stat-val"
                  style={{ color: ov.qa_error_count > 0 ? "var(--error)" : ov.qa_warning_count > 0 ? "var(--warning)" : "var(--success)" }}
                >
                  {ov.qa_error_count} / {ov.qa_warning_count}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Interactive Staged Edits Card (appears whenever staged edits are pending!) */}
        {project && ov && ov.pending_staged_count > 0 && (
          <div className="agent-card" data-testid="agent-staged-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="badge staged">+{ov.pending_staged_count} staged</span>
                <span>Предложенные правки ожидают Review</span>
              </div>
              {ov.conflict_staged_count > 0 && (
                <span className="badge warn">конфликтов: {ov.conflict_staged_count}</span>
              )}
            </div>

            {stagedPreview.length > 0 && (
              <div className="stage-preview">
                {stagedPreview.slice(0, 4).map((row) => (
                  <div key={row.id} className="sp-row">
                    <span className="sp-spk">{row.speaker_tag ?? "—"}</span>
                    <span className="sp-orig" title={row.original_text}>
                      {row.original_text}
                    </span>
                    <span className="sp-new" title={row.pending_staged[0]?.proposed_text}>
                      {row.pending_staged[0]?.proposed_text}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="m3-btn success sm"
                onClick={() => void acceptScope({ kind: "all" }, true)}
              >
                <IconCheck size={12} /> Accept Clean → Draft
              </button>
              <button
                type="button"
                className="m3-btn tonal sm"
                onClick={() => {
                  setUiMode("workbench");
                  void setFilterPreset("staged");
                }}
              >
                Открыть в редакторе
              </button>
              <button
                type="button"
                className="m3-btn ghost sm"
                onClick={() => void rejectScope({ kind: "all" })}
              >
                Отклонить все
              </button>
            </div>
          </div>
        )}

        {/* Recent Checkpoints quick rollback card */}
        {project && project.checkpoints.length > 0 && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <IconHistory size={13} />
                <span>Последние чекпоинты ({project.checkpoints.length})</span>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {project.checkpoints.slice(0, 3).map((cp) => (
                <div key={cp.id} className="cp-item">
                  <div className="cp-meta">
                    <span className="cp-label">{cp.label}</span>
                    <span className="hud-muted">
                      {cp.kind === "bible" ? "Библия" : "Реплики"} · {cp.items_count} изм.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    onClick={() => void rollbackCheckpoint(cp.id)}
                  >
                    ↺ Откатить
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Activity & Chat Feed */}
        {activityFeed.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="msg-user">
              {msg.text}
            </div>
          ) : (
            <div key={msg.id} className="msg-agent">
              {msg.tools && msg.tools.length > 0 && (
                <div className="tool-strip">
                  {msg.tools.map((t, i) => (
                    <span key={i} className="tool-chip">
                      <span className="ok-mark">✓</span> {t}
                    </span>
                  ))}
                </div>
              )}
              <div className="agent-text">{msg.text}</div>
            </div>
          ),
        )}
      </div>

      {/* Bottom M3 Composer */}
      <div className="composer-wrap">
        <div className="composer">
          <textarea
            className="composer-input"
            rows={1}
            placeholder={
              project
                ? "Введите команду (/qa, /sync, /bible, /search <текст>) или запрос к агенту…"
                : "Откройте проект, чтобы начать работу с агентом…"
            }
            value={composerText}
            disabled={!project}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />
          <div className="composer-bar">
            <div className="driver-pills">
              <span className="drv-chip" title="Подключение встроенного API и внешних harness'ов запланировано на Этапы 3–4">
                Local Commands · Этап 2
              </span>
              <span className="drv-chip">API / ACP / Claude / Codex / pi → Этап 3–4</span>
            </div>
            <button
              type="button"
              className="m3-btn primary sm"
              disabled={!project || !composerText.trim()}
              onClick={() => void handleSend()}
            >
              Отправить ↵
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
