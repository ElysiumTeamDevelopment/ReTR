import { Modal } from "../common/Modal";
import { useProjectStore } from "../../store/project";

const MAX_DETAILS = 10;

function DetailList({ title, details }: { title: string; details: string[] }) {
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
      {details.length > MAX_DETAILS && <p>…и ещё {details.length - MAX_DETAILS}</p>}
    </div>
  );
}

export function PrepareReportDialog() {
  const report = useProjectStore((s) => s.lastReport);
  const open = useProjectStore((s) => s.reportOpen);
  const setReportOpen = useProjectStore((s) => s.setReportOpen);

  if (!open || report === null) return null;

  return (
    <Modal
      title="Project preparation report"
      onClose={() => setReportOpen(false)}
      footer={
        <button className="btn btn-primary" onClick={() => setReportOpen(false)}>
          Close
        </button>
      }
    >
      <div className="prep-summary">
        <p>
          <strong>RPA:</strong> processed {report.rpa_processed} · skipped {report.rpa_skipped} ·
          errors {report.rpa_errors}
        </p>
        <p>
          <strong>RPYC:</strong> processed {report.rpyc_processed} · skipped {report.rpyc_skipped} ·
          errors {report.rpyc_errors}
        </p>
        <p>
          <strong>Tools:</strong> unrpa {report.unrpa_available ? "available" : "unavailable"} ·
          unrpyc {report.unrpyc_available ? "available" : "unavailable"}
        </p>
        <p>
          <strong>Duration:</strong> {(report.duration_ms / 1000).toFixed(1)} s
        </p>
      </div>
      <DetailList title="RPA errors" details={report.rpa_error_details} />
      <DetailList title="RPYC errors" details={report.rpyc_error_details} />
      {!report.unrpyc_available && (
        <p className="panel-hint">
          unrpyc sidecar is not built. Decompile .rpyc manually or build the sidecar
          (sidecar/build/build.ps1|build.sh).
        </p>
      )}
    </Modal>
  );
}
