import { ArrowRightIcon } from "./Icons";

interface LandingPageProps {
  onLogin: () => void;
}

export function LandingPage({ onLogin }: LandingPageProps) {
  return (
    <div className="landing-shell">
      <div className="landing-glow" aria-hidden="true" />

      <header className="landing-nav">
        <div className="landing-nav-inner">
          <div className="brand-lockup">
            <span className="brand-glyph" aria-hidden="true" />
            <span className="brand-mark">StateSync</span>
          </div>

          <nav className="landing-nav-actions" aria-label="Account navigation">
            <button
              type="button"
              className="btn-primary btn-with-icon"
              onClick={onLogin}
            >
              <span>Log in</span>
              <ArrowRightIcon width={13} height={13} />
            </button>
          </nav>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <h1 className="landing-title">
            A notepad that resumes your exact working session.
          </h1>
          <p className="landing-lead">
            StateSync ties your live workspace state to your account—not just saved files.
            Log in from another browser, tab, or device to reopen the same note at the exact
            cursor position, scroll offset, workflow stage, and unfinished rename draft.
          </p>
        </section>

        <section className="landing-ledger" aria-label="How StateSync works">
          <div className="ledger-item">
            <h2 className="ledger-title">Session-first HTTP sync</h2>
            <p className="ledger-body">
              Note patches and UI state flush 400ms after edits, every 5 seconds while dirty, and
              via keepalive on tab close. No WebSockets or workspace codes—login is the resume.
            </p>
          </div>
          <div className="ledger-item">
            <h2 className="ledger-title">Offline IndexedDB queue</h2>
            <p className="ledger-body">
              Changes persist locally first. Toggle Go offline (Demo) or lose connectivity to queue
              saves on the device, then replay them sequentially when back online.
            </p>
          </div>
          <div className="ledger-item">
            <h2 className="ledger-title">Patch-based conflict merge</h2>
            <p className="ledger-body">
              Non-overlapping edits on stale revisions merge cleanly with diff-match-patch.
              Overlapping edits return HTTP 409 with Keep mine, Keep theirs, and Keep both.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
