import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, IpcError } from "../../api/ipc";
import type { AboutOk } from "../../api/types";
import { useUiStore } from "../../store/ui";
import { Modal } from "../common/Modal";

const LICENSE_TEXT = `MIT License

Copyright (c) 2026 SDV284

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

type AboutTab = "about" | "license";

/** О программе: версия, пути, статусы инструментов + текст лицензии (Фаза 5). */
export function AboutDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.aboutOpen);
  const setOpen = useUiStore((s) => s.setAboutOpen);
  const [info, setInfo] = useState<AboutOk | null>(null);
  const [tab, setTab] = useState<AboutTab>("about");

  useEffect(() => {
    if (!open) return;
    setInfo(null);
    setTab("about");
    api
      .appAbout()
      .then(setInfo)
      .catch((e: unknown) => {
        useUiStore
          .getState()
          .pushToast("error", e instanceof IpcError ? `[${e.code}] ${e.message}` : String(e));
      });
  }, [open]);

  if (!open) return null;

  return (
    <Modal
      title={t("dialogs.about.title")}
      onClose={() => setOpen(false)}
      footer={
        <button className="btn btn-primary" onClick={() => setOpen(false)}>
          {t("common.ok")}
        </button>
      }
    >
      <div className="about-dialog">
        <div className="about-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === "about"}
            className={tab === "about" ? "active" : ""}
            onClick={() => setTab("about")}
          >
            {t("dialogs.about.tabAbout")}
          </button>
          <button
            role="tab"
            aria-selected={tab === "license"}
            className={tab === "license" ? "active" : ""}
            onClick={() => setTab("license")}
          >
            {t("dialogs.about.tabLicense")}
          </button>
        </div>
        {tab === "about" ? (
          <>
            <p className="about-name">
              {t("app.name")} — {t("app.tagline")}
            </p>
            <p>
              {t("dialogs.about.version")}: <b>{info?.version ?? "…"}</b>
            </p>
            {info?.log_dir && (
              <p>
                {t("dialogs.about.logDir")}: <code>{info.log_dir}</code>
              </p>
            )}
            {info?.config_dir && (
              <p>
                {t("dialogs.about.configDir")}: <code>{info.config_dir}</code>
              </p>
            )}
            <p>
              {t("dialogs.about.unrpyc")}:{" "}
              {info
                ? info.unrpyc_available
                  ? t("dialogs.about.available")
                  : t("dialogs.about.unavailable")
                : "…"}
            </p>
          </>
        ) : (
          <pre className="about-license">{LICENSE_TEXT}</pre>
        )}
      </div>
    </Modal>
  );
}
