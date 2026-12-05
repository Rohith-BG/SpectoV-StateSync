import type { ConflictState } from "../services/sessionSync";
import type { ConflictChoice } from "../types";
import { AlertIcon } from "./Icons";

interface ConflictPanelProps {
  conflict: ConflictState;
  busy: boolean;
  onResolve: (choice: ConflictChoice) => void;
}

export function ConflictPanel({ conflict, busy, onResolve }: ConflictPanelProps) {
  return (
    <section className="conflict-panel" role="alert" aria-label="Sync conflict">
      <div className="conflict-header">
        <div className="conflict-title-row">
          <AlertIcon className="conflict-icon" />
          <h3 className="conflict-title">Conflicting edits in the same lines</h3>
        </div>
        <p className="conflict-subtitle">
          Another device saved revision {conflict.details.serverRevision} while this device held overlapping changes. Choose which version to keep.
        </p>
      </div>

      <div className="conflict-columns">
        <div className="conflict-box">
          <div className="conflict-box-label">Your draft (this device)</div>
          <pre className="conflict-preview">{conflict.localBody || "(empty)"}</pre>
        </div>
        <div className="conflict-box">
          <div className="conflict-box-label">
            Server text (revision {conflict.details.serverRevision})
          </div>
          <pre className="conflict-preview">{conflict.details.serverBody || "(empty)"}</pre>
        </div>
      </div>

      <div className="conflict-actions">
        <button
          type="button"
          className="btn-secondary"
          disabled={busy}
          onClick={() => onResolve("keep-mine")}
        >
          {busy ? "Applying..." : "Keep mine"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={busy}
          onClick={() => onResolve("keep-theirs")}
        >
          {busy ? "Applying..." : "Keep theirs"}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => onResolve("keep-both")}
        >
          {busy ? "Applying..." : "Keep both"}
        </button>
      </div>
    </section>
  );
}
