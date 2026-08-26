import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, IpcError } from "../../api/ipc";
import type { AboutOk } from "../../api/types";
import { useUiStore } from "../../store/ui";
import { Modal } from "../common/Modal";

/** О программе: версия, пути, статусы инструментов (Фаза 5). */
export function AboutDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.aboutOpen);
  const setOpen = useUiStore((s) => s.setAboutOpen);
  const [info, setInfo] = useState<AboutOk | null>(null);

  useEffect(() => {
    if (!open) return;
    setInfo(null);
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
        <p>
          {t("dialogs.about.repository")}:{" "}
          <a
            href="https://github.com/SDV284/rpyedit"
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              void openExternal("https://github.com/SDV284/rpyedit");
            }}
          >
            github.com/SDV284/rpyedit
          </a>
        </p>
        <p>{t("dialogs.about.license")}</p>
      </div>
    </Modal>
  );
}

async function openExternal(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    // Не Tauri/нет плагина — тихий fallback.
  }
}
