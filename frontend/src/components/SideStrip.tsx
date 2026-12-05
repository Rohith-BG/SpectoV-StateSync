import type { NoteRecord, SessionInput } from "../types";
import { CheckIcon, CloseIcon } from "./Icons";

interface SideStripProps {
  session: SessionInput;
  openNote: NoteRecord | null;
  pendingCount: number;
  isOffline: boolean;
  errorMessage: string | null;
  onConfirmRename: () => void;
  onDiscardRename: () => void;
}

export function SideStrip({
  session,
  openNote,
  pendingCount,
  isOffline,
  errorMessage,
  onConfirmRename,
  onDiscardRename,
}: SideStripProps) {
  return (
    <aside className="side-strip" aria-label="Session details">
      <section className="strip-section">
        <div className="strip-card-header">
          <h3 className="strip-title">Pending action</h3>
        </div>

        {session.pendingAction?.type === "rename" ? (
          <div className="pending-chip">
            <div className="pending-chip-label">Rename in progress</div>
            <div className="pending-chip-value">
              “{session.pendingAction.draftTitle || "Untitled note"}”
            </div>
            <div className="pending-chip-actions">
              <button type="button" className="btn-secondary btn-sm btn-with-icon" onClick={onConfirmRename}>
                <CheckIcon width={12} height={12} />
                <span>Confirm</span>
              </button>
              <button type="button" className="btn-quiet btn-sm btn-with-icon" onClick={onDiscardRename}>
                <CloseIcon width={12} height={12} />
                <span>Discard</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="strip-muted">No unfinished action.</p>
        )}
      </section>

      <section className="strip-section strip-meta">
        <div className="strip-card-header">
          <h3 className="strip-title">Session</h3>
        </div>
        <dl className="meta-list">
          <div>
            <dt>Connection</dt>
            <dd className={isOffline ? "meta-warn" : "meta-ok"}>
              {isOffline ? "Offline" : "Online"}
            </dd>
          </div>
          <div>
            <dt>Device</dt>
            <dd>{session.deviceName}</dd>
          </div>
          <div>
            <dt>Cursor</dt>
            <dd>
              {session.selectionStart === session.selectionEnd
                ? `char ${session.selectionStart}`
                : `${session.selectionStart}–${session.selectionEnd}`}
            </dd>
          </div>
          <div>
            <dt>Scroll</dt>
            <dd>{session.scrollTop}px</dd>
          </div>
          {openNote && (
            <div>
              <dt>Revision</dt>
              <dd>r{openNote.revision}</dd>
            </div>
          )}
          <div>
            <dt>Queued saves</dt>
            <dd>{pendingCount}</dd>
          </div>
        </dl>

        {isOffline && pendingCount > 0 && (
          <p className="strip-warning">
            Local queue is ahead of the server ({pendingCount} pending).
          </p>
        )}

        {errorMessage && (
          <p className="strip-error" role="alert">
            {errorMessage}
          </p>
        )}
      </section>
    </aside>
  );
}
