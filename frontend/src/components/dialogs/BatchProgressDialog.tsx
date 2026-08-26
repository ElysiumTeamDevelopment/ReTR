import { useTranslation } from "react-i18next";
import type { BatchDetail } from "../../api/types";
import { useJobsStore } from "../../store/jobs";
import { Modal } from "../common/Modal";

const MAX_DETAILS = 10;

export function BatchProgressDialog() {
  const { t } = useTranslation();
  const running = useJobsStore((s) => s.batchRunning);
  const progress = useJobsStore((s) => s.batchProgress);
  const report = useJobsStore((s) => s.batchReport);
  const open = useJobsStore((s) => s.batchReportOpen);
  const setOpen = useJobsStore((s) => s.setBatchReportOpen);
  const cancelBatch = useJobsStore((s) => s.cancelBatch);

  if (!open || (!running && report === null)) return null;

  const done = progress?.done ?? report?.processed ?? 0;
  const total = progress?.total ?? report?.total ?? 0;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  const detailText = (d: BatchDetail): string =>
    d.error
      ? t("dialogs.batch.detailError", { id: d.item_id, error: d.error })
      : t("dialogs.batch.detailWarning", { id: d.item_id, warning: d.warning ?? "" });

  return (
    <Modal
      title={t("dialogs.batch.title")}
      onClose={running ? undefined : () => setOpen(false)}
      footer={
        running ? (
          <button className="btn btn-danger" onClick={() => void cancelBatch()}>
            {t("common.cancel")}
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => setOpen(false)}>
            {t("common.close")}
          </button>
        )
      }
    >
      {running ? (
        <div className="project-progress">
          <div className="project-progress-bar">
            <div className="project-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <span className="project-progress-text">
            {t("dialogs.batch.progress", { done, total })}
          </span>
        </div>
      ) : (
        report !== null && (
          <>
            <div className="prep-summary">
              <p>
                {report.cancelled
                  ? t("dialogs.batch.cancelled")
                  : report.errors > 0
                    ? t("dialogs.batch.finishedErrors")
                    : t("dialogs.batch.finished")}
              </p>
              <p>
                <strong>{t("dialogs.batch.result")}</strong>{" "}
                {t("dialogs.batch.stats", {
                  success: report.success,
                  errors: report.errors,
                  warnings: report.warnings,
                  total: report.total,
                })}
              </p>
              {!report.made_changes && <p className="panel-hint">{t("dialogs.batch.noChanges")}</p>}
            </div>
            {report.details.length > 0 && (
              <div className="prep-details">
                <h4>{t("dialogs.batch.details")}</h4>
                <ul>
                  {report.details.slice(0, MAX_DETAILS).map((d, i) => (
                    <li key={i}>{detailText(d)}</li>
                  ))}
                </ul>
                {report.details.length > MAX_DETAILS && (
                  <p>
                    {t("dialogs.batch.andMore", { count: report.details.length - MAX_DETAILS })}
                  </p>
                )}
              </div>
            )}
          </>
        )
      )}
    </Modal>
  );
}
