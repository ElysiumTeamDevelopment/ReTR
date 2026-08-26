import type { BatchDetail } from "../../api/types";
import { useJobsStore } from "../../store/jobs";
import { Modal } from "../common/Modal";

const MAX_DETAILS = 10;

function detailText(d: BatchDetail): string {
  if (d.error) return `Item ${d.item_id}: ${d.error}`;
  return `Item ${d.item_id}: ${d.warning ?? ""}`;
}

export function BatchProgressDialog() {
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

  return (
    <Modal
      title="Batch Google Translate"
      onClose={running ? undefined : () => setOpen(false)}
      footer={
        running ? (
          <button className="btn btn-danger" onClick={() => void cancelBatch()}>
            Cancel
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => setOpen(false)}>
            Close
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
            Translating lines… {done} / {total}
          </span>
        </div>
      ) : (
        report !== null && (
          <>
            <div className="prep-summary">
              <p>
                {report.cancelled
                  ? "Batch translation cancelled."
                  : report.errors > 0
                    ? "Batch translation finished with errors."
                    : "Batch translation finished."}
              </p>
              <p>
                <strong>Result:</strong> success {report.success} · errors {report.errors} ·
                warnings {report.warnings} · total {report.total}
              </p>
              {!report.made_changes && <p className="panel-hint">No lines were changed.</p>}
            </div>
            {report.details.length > 0 && (
              <div className="prep-details">
                <h4>Details</h4>
                <ul>
                  {report.details.slice(0, MAX_DETAILS).map((d, i) => (
                    <li key={i}>{detailText(d)}</li>
                  ))}
                </ul>
                {report.details.length > MAX_DETAILS && (
                  <p>…and {report.details.length - MAX_DETAILS} more</p>
                )}
              </div>
            )}
          </>
        )
      )}
    </Modal>
  );
}
