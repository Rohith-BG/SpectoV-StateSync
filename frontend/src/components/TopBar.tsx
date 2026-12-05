import type { SyncStatus } from "../services/sessionSync";
import { CloseIcon, WifiIcon, WifiOffIcon } from "./Icons";

interface TopBarProps {
  email: string;
  status: SyncStatus;
  manualOffline: boolean;
  browserOnline: boolean;
  pendingCount: number;
  restoredFromServer: boolean;
  restoredDeviceName: string | null;
  onDismissBanner: () => void;
  onToggleOffline: () => void;
  onLogout: () => void;
}

function statusCopy(status: SyncStatus, pendingCount: number, browserOnline: boolean): string {
  switch (status) {
    case "saved":
      return "Saved";
    case "saving":
      return "Saving...";
    case "dirty":
      return pendingCount > 0 ? `Unsaved (${pendingCount})` : "Unsaved changes";
    case "offline": {
      const prefix = browserOnline ? "Offline (Demo)" : "Offline";
      return pendingCount > 0 ? `${prefix} · ${pendingCount} queued` : prefix;
    }
    case "conflict":
      return "Conflict";
    case "error":
      return pendingCount > 0 ? `Retry queued (${pendingCount})` : "Save error";
  }
}

export function TopBar({
  email,
  status,
  manualOffline,
  browserOnline,
  pendingCount,
  restoredFromServer,
  restoredDeviceName,
  onDismissBanner,
  onToggleOffline,
  onLogout,
}: TopBarProps) {
  const isOffline = status === "offline";

  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand-lockup">
          <span className="brand-glyph" aria-hidden="true" />
          <span className="brand-mark">StateSync</span>
        </div>
        {restoredFromServer && (
          <div className="resume-banner" role="status">
            <span>
              Continued from where you left off
              {restoredDeviceName ? ` · ${restoredDeviceName}` : ""}
            </span>
            <button
              type="button"
              className="banner-dismiss"
              onClick={onDismissBanner}
              aria-label="Dismiss resume notice"
            >
              <CloseIcon width={12} height={12} />
            </button>
          </div>
        )}
      </div>

      <div className="top-bar-right">
        <span
          className={`status-pill status-${status}`}
          title={isOffline && pendingCount > 0 ? "Local queue is ahead of server" : undefined}
        >
          <span className="status-dot" aria-hidden="true" />
          {statusCopy(status, pendingCount, browserOnline)}
        </span>

        <button
          type="button"
          className={`btn-offline-demo btn-with-icon ${manualOffline ? "is-offline-active" : ""}`}
          onClick={onToggleOffline}
          aria-pressed={manualOffline}
        >
          {manualOffline ? <WifiIcon /> : <WifiOffIcon />}
          <span>{manualOffline ? "Go online (Demo)" : "Go offline (Demo)"}</span>
        </button>

        <span className="top-divider" aria-hidden="true" />

        <span className="account-email" title={email}>
          {email}
        </span>

        <button type="button" className="btn-quiet" onClick={onLogout}>
          Log out
        </button>
      </div>
    </header>
  );
}
