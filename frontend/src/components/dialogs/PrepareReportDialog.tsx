import { useTranslation } from "react-i18next";
import { Modal } from "../common/Modal";
import { useProjectStore } from "../../store/project";

const MAX_DETAILS = 10;

function DetailList({ title, details }: { title: string; details: string[] }) {
  const { t } = useTranslation();
  if (details.length === 0) return null;
  const shown = details.slice(0, MAX_DETAILS);
  return (
    <div className="prep-details">
      <h4>{title}</h4>
      <ul>
        {shown.map((d, i) => (
          <li key={i}>{d}</li>
        ))}
      </ul>
      {details.length > MAX_DETAILS && (
        <p>{t("dialogs.prepReport.andMore", { count: details.length - MAX_DETAILS })}</p>
      )}
    </div>
  );
}

export function PrepareReportDialog() {
  const { t } = useTranslation();
  const report = useProjectStore((s) => s.lastReport);
  const open = useProjectStore((s) => s.reportOpen);
  const setReportOpen = useProjectStore((s) => s.setReportOpen);

  if (!open || report === null) return null;

  return (
    <Modal
      title={t("dialogs.prepReport.title")}
      onClose={() => setReportOpen(false)}
      footer={
        <button className="btn btn-primary" onClick={() => setReportOpen(false)}>
          {t("common.close")}
        </button>
      }
    >
      <div className="prep-summary">
        <p>
          <strong>{t("dialogs.prepReport.rpa")}</strong>{" "}
          {t("dialogs.prepReport.stats", {
            processed: report.rpa_processed,
            skipped: report.rpa_skipped,
            errors: report.rpa_errors,
          })}
        </p>
        <p>
          <strong>{t("dialogs.prepReport.rpyc")}</strong>{" "}
          {t("dialogs.prepReport.stats", {
            processed: report.rpyc_processed,
            skipped: report.rpyc_skipped,
            errors: report.rpyc_errors,
          })}
        </p>
        <p>
          <strong>{t("dialogs.prepReport.tools")}</strong> unrpa{" "}
          {report.unrpa_available
            ? t("dialogs.prepReport.available")
            : t("dialogs.prepReport.unavailable")}{" "}
          · unrpyc{" "}
          {report.unrpyc_available
            ? t("dialogs.prepReport.available")
            : t("dialogs.prepReport.unavailable")}
        </p>
        <p>
          <strong>{t("dialogs.prepReport.duration")}</strong>{" "}
          {(report.duration_ms / 1000).toFixed(1)} {t("dialogs.prepReport.seconds")}
        </p>
      </div>
      <DetailList title={t("dialogs.prepReport.rpaErrors")} details={report.rpa_error_details} />
      <DetailList title={t("dialogs.prepReport.rpycErrors")} details={report.rpyc_error_details} />
      {!report.unrpyc_available && (
        <p className="panel-hint">{t("dialogs.prepReport.sidecarHint")}</p>
      )}
    </Modal>
  );
}
