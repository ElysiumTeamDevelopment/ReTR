import { useEffect, useState } from "react";
import type { CharacterCard, GlossaryTermInput } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { IconClose, IconPlus, IconTrash } from "../common/Icons";

type BibleTab = "rules" | "characters" | "glossary";

function parseAddressing(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(",")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}

function formatAddressing(map: Record<string, string>): string {
  return Object.entries(map)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}

export function BibleEditor() {
  const bible = useRetrStore((s) => s.bible);
  const loadBible = useRetrStore((s) => s.loadBible);
  const updateStyleRules = useRetrStore((s) => s.updateStyleRules);
  const setBibleWritePolicy = useRetrStore((s) => s.setBibleWritePolicy);
  const upsertCharacter = useRetrStore((s) => s.upsertCharacter);
  const deleteCharacter = useRetrStore((s) => s.deleteCharacter);
  const upsertGlossaryTerm = useRetrStore((s) => s.upsertGlossaryTerm);
  const deleteGlossaryTerm = useRetrStore((s) => s.deleteGlossaryTerm);

  const [tab, setTab] = useState<BibleTab>("characters");
  const [rulesDraft, setRulesDraft] = useState("");
  const [rulesDirty, setRulesDirty] = useState(false);

  // Character form
  const [charFormOpen, setCharFormOpen] = useState(false);
  const [charTag, setCharTag] = useState("");
  const [charOrig, setCharOrig] = useState("");
  const [charTrans, setCharTrans] = useState("");
  const [charGender, setCharGender] = useState("");
  const [charStyle, setCharStyle] = useState("");
  const [charAddr, setCharAddr] = useState("");
  const [charNotes, setCharNotes] = useState("");

  // Glossary form
  const [glFormOpen, setGlFormOpen] = useState(false);
  const [glSource, setGlSource] = useState("");
  const [glTarget, setGlTarget] = useState("");
  const [glCase, setGlCase] = useState(false);
  const [glForbidden, setGlForbidden] = useState("");
  const [glNotes, setGlNotes] = useState("");

  useEffect(() => {
    if (!bible) void loadBible();
  }, [bible, loadBible]);

  useEffect(() => {
    if (bible && !rulesDirty) {
      setRulesDraft(bible.style_rules_md);
    }
  }, [bible, rulesDirty]);

  if (!bible) {
    return <div className="hud-muted">Загрузка Библии перевода…</div>;
  }

  const startEditChar = (c?: CharacterCard) => {
    setCharTag(c?.tag ?? "");
    setCharOrig(c?.original_name ?? "");
    setCharTrans(c?.translated_name ?? "");
    setCharGender(c?.gender ?? "");
    setCharStyle(c?.speech_style ?? "");
    setCharAddr(c ? formatAddressing(c.addressing) : "");
    setCharNotes(c?.notes ?? "");
    setCharFormOpen(true);
  };

  const handleSaveChar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charTag.trim()) return;
    const ok = await upsertCharacter({
      tag: charTag.trim(),
      original_name: charOrig.trim() || charTag.trim(),
      translated_name: charTrans.trim() || charOrig.trim() || charTag.trim(),
      gender: charGender.trim() || null,
      speech_style: charStyle.trim() || null,
      addressing: parseAddressing(charAddr),
      notes: charNotes.trim() || null,
    });
    if (ok) setCharFormOpen(false);
  };

  const handleSaveGlossary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!glSource.trim() || !glTarget.trim()) return;
    const input: GlossaryTermInput = {
      source_term: glSource.trim(),
      target_term: glTarget.trim(),
      case_sensitive: glCase,
      forbidden: glForbidden
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      notes: glNotes.trim() || null,
    };
    const ok = await upsertGlossaryTerm(input);
    if (ok) {
      setGlFormOpen(false);
      setGlSource("");
      setGlTarget("");
      setGlForbidden("");
      setGlNotes("");
      setGlCase(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {/* Agent Write Policy */}
      <div className="bible-card">
        <div className="hud-row">
          <span className="hud-muted">Права агента на Библию</span>
          <div className="m3-segmented" style={{ width: 176 }}>
            <button
              type="button"
              className={bible.write_policy === "checkpoint" ? "active" : ""}
              onClick={() => void setBibleWritePolicy("checkpoint")}
            >
              Checkpoint
            </button>
            <button
              type="button"
              className={bible.write_policy === "read_only" ? "active" : ""}
              onClick={() => void setBibleWritePolicy("read_only")}
            >
              Read-Only
            </button>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="bible-tabs">
        <button
          type="button"
          className={tab === "characters" ? "active" : ""}
          onClick={() => setTab("characters")}
        >
          Персонажи ({bible.characters.length})
        </button>
        <button
          type="button"
          className={tab === "glossary" ? "active" : ""}
          onClick={() => setTab("glossary")}
        >
          Глоссарий ({bible.glossary.length})
        </button>
        <button
          type="button"
          className={tab === "rules" ? "active" : ""}
          onClick={() => setTab("rules")}
        >
          Правила
        </button>
      </div>

      {/* Tab: Characters */}
      {tab === "characters" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="hud-row">
            <span className="hud-muted">Персонажи из AST и ручные карточки</span>
            <button type="button" className="m3-btn tonal sm" onClick={() => startEditChar()}>
              <IconPlus size={11} /> Добавить
            </button>
          </div>

          {charFormOpen && (
            <form className="bible-form" onSubmit={(e) => void handleSaveChar(e)}>
              <div className="form-grid-2">
                <input
                  className="m3-input"
                  placeholder="Тег (напр. s)"
                  value={charTag}
                  onChange={(e) => setCharTag(e.target.value)}
                  required
                />
                <select
                  className="m3-select"
                  value={charGender}
                  onChange={(e) => setCharGender(e.target.value)}
                >
                  <option value="">Пол: не указан</option>
                  <option value="f">Женский (f)</option>
                  <option value="m">Мужской (m)</option>
                  <option value="nb">Нейтральный (nb)</option>
                </select>
              </div>
              <div className="form-grid-2">
                <input
                  className="m3-input"
                  placeholder="Оригинал (Sayori)"
                  value={charOrig}
                  onChange={(e) => setCharOrig(e.target.value)}
                />
                <input
                  className="m3-input"
                  placeholder="Перевод (Сайори)"
                  value={charTrans}
                  onChange={(e) => setCharTrans(e.target.value)}
                />
              </div>
              <input
                className="m3-input"
                placeholder="Стиль речи (живая, разговорная)"
                value={charStyle}
                onChange={(e) => setCharStyle(e.target.value)}
              />
              <input
                className="m3-input"
                placeholder="Обращения: mc: ты, teacher: вы"
                value={charAddr}
                onChange={(e) => setCharAddr(e.target.value)}
              />
              <input
                className="m3-input"
                placeholder="Заметки"
                value={charNotes}
                onChange={(e) => setCharNotes(e.target.value)}
              />
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => setCharFormOpen(false)}
                >
                  Отмена
                </button>
                <button type="submit" className="m3-btn primary sm">
                  Сохранить
                </button>
              </div>
            </form>
          )}

          {bible.characters.length === 0 ? (
            <div className="bible-card hud-muted">
              Персонажей пока нет. После генерации tl из .rpyc они появятся автоматически.
            </div>
          ) : (
            bible.characters.map((c) => (
              <div key={c.tag} className="bible-card">
                <div className="hud-row">
                  <div>
                    <span className="badge primary" style={{ marginRight: 6 }}>
                      {c.tag}
                    </span>
                    <strong>{c.original_name}</strong> → <strong>{c.translated_name}</strong>
                    {c.gender && (
                      <span className="hud-muted" style={{ marginLeft: 5 }}>
                        ({c.gender})
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 2 }}>
                    <button
                      type="button"
                      className="m3-btn ghost sm"
                      onClick={() => startEditChar(c)}
                    >
                      Изм.
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Удалить персонажа"
                      onClick={() => void deleteCharacter(c.tag)}
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                </div>
                {c.speech_style && <div className="hud-muted">Стиль: {c.speech_style}</div>}
                {Object.keys(c.addressing).length > 0 && (
                  <div className="hud-muted">Обращения: {formatAddressing(c.addressing)}</div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: Glossary */}
      {tab === "glossary" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="hud-row">
            <span className="hud-muted">Проверяется детерминированным QA</span>
            <button
              type="button"
              className="m3-btn tonal sm"
              onClick={() => setGlFormOpen((v) => !v)}
            >
              <IconPlus size={11} /> Термин
            </button>
          </div>

          {glFormOpen && (
            <form className="bible-form" onSubmit={(e) => void handleSaveGlossary(e)}>
              <div className="form-grid-2">
                <input
                  className="m3-input"
                  placeholder="Оригинал (Literature Club)"
                  value={glSource}
                  onChange={(e) => setGlSource(e.target.value)}
                  required
                />
                <input
                  className="m3-input"
                  placeholder="Перевод (Литературный клуб)"
                  value={glTarget}
                  onChange={(e) => setGlTarget(e.target.value)}
                  required
                />
              </div>
              <input
                className="m3-input"
                placeholder="Нежелательные кальки через запятую"
                value={glForbidden}
                onChange={(e) => setGlForbidden(e.target.value)}
              />
              <label className="hud-row" style={{ justifyContent: "flex-start" }}>
                <input
                  type="checkbox"
                  checked={glCase}
                  onChange={(e) => setGlCase(e.target.checked)}
                />
                <span>Учитывать регистр</span>
              </label>
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => setGlFormOpen(false)}
                >
                  Отмена
                </button>
                <button type="submit" className="m3-btn primary sm">
                  Сохранить и пересчитать QA
                </button>
              </div>
            </form>
          )}

          {bible.glossary.length === 0 ? (
            <div className="bible-card hud-muted">
              Глоссарий пуст. Добавьте ключевые термины новеллы — `retr-qa` начнёт проверять их в каждом переводе.
            </div>
          ) : (
            bible.glossary.map((g) => (
              <div key={g.id} className="bible-card">
                <div className="hud-row">
                  <div>
                    <strong>{g.source_term}</strong> → <strong>{g.target_term}</strong>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Удалить термин"
                    onClick={() => void deleteGlossaryTerm(g.source_term)}
                  >
                    <IconTrash size={12} />
                  </button>
                </div>
                {g.forbidden.length > 0 && (
                  <div className="hud-muted">Запрещено: {g.forbidden.join(", ")}</div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: Style rules */}
      {tab === "rules" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <textarea
            className="m3-textarea"
            rows={10}
            placeholder="Правила стиля перевода (Markdown): буква «ё», обращение на «ты/вы», адаптация шуток…"
            value={rulesDraft}
            onChange={(e) => {
              setRulesDraft(e.target.value);
              setRulesDirty(true);
            }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
            <button
              type="button"
              className="m3-btn primary sm"
              disabled={!rulesDirty}
              onClick={() => {
                void updateStyleRules(rulesDraft).then((ok) => {
                  if (ok) setRulesDirty(false);
                });
              }}
            >
              Сохранить правила
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function BibleDrawer() {
  const open = useRetrStore((s) => s.bibleDrawerOpen);
  const setOpen = useRetrStore((s) => s.setBibleDrawerOpen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <aside className="drawer-panel" role="dialog" aria-label="Библия перевода">
        <div className="drawer-head">
          <span className="drawer-title">Библия перевода</span>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Закрыть">
            <IconClose size={13} />
          </button>
        </div>
        <div className="drawer-body">
          <BibleEditor />
        </div>
      </aside>
    </div>
  );
}
