import { useEffect, useRef, useState } from "react";
import { AuthScreen } from "./components/AuthScreen";
import { LandingPage } from "./components/LandingPage";
import { NoteEditor } from "./components/NoteEditor";
import { NoteList } from "./components/NoteList";
import { SideStrip } from "./components/SideStrip";
import { TopBar } from "./components/TopBar";
import type { AuthApi, AuthStorage, LocalStore, WorkspaceApi } from "./ports";
import { SessionSync, type SyncViewState } from "./services/sessionSync";
import type { AuthResult, PublicUser } from "./types";

interface AppProps {
  authApi: AuthApi;
  workspaceApi: WorkspaceApi;
  authStorage: AuthStorage;
  localStore: LocalStore;
}

export function App({ authApi, workspaceApi, authStorage, localStore }: AppProps) {
  const [user, setUser] = useState<PublicUser | null>(() => {
    const token = authStorage.getToken();
    const savedUser = authStorage.getUser();
    return token && savedUser ? savedUser : null;
  });

  const [syncState, setSyncState] = useState<SyncViewState | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(authStorage.getToken() && authStorage.getUser()));
  const [bootError, setBootError] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [unauthScreen, setUnauthScreen] = useState<"landing" | "auth">("landing");

  const syncRef = useRef<SessionSync | null>(null);

  useEffect(() => {
    if (!user) {
      setSyncState(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setBootError(null);
    setBannerDismissed(false);

    const sync = new SessionSync({
      user,
      deviceName: authStorage.getDeviceName(),
      api: workspaceApi,
      localStore,
      onUnauthorized: () => {
        if (cancelled) return;
        authStorage.clearAuth();
        setUser(null);
      },
    });
    syncRef.current = sync;

    const unsubscribe = sync.subscribe((next) => {
      if (!cancelled) {
        setSyncState(next);
      }
    });

    sync
      .initialize()
      .then(() => {
        if (!cancelled) {
          setLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setLoading(false);
          setBootError(error instanceof Error ? error.message : "Could not load your session.");
        }
      });

    return () => {
      cancelled = true;
      unsubscribe();
      sync.dispose();
      syncRef.current = null;
    };
  }, [user, authStorage, localStore, workspaceApi]);

  function handleAuthenticated(result: AuthResult) {
    authStorage.setAuth(result.token, result.user);
    setUser(result.user);
  }

  async function handleLogout() {
    const currentUser = user;
    syncRef.current?.clearPendingSession();
    syncRef.current?.dispose();
    syncRef.current = null;
    authStorage.clearAuth();
    if (currentUser) {
      await localStore.clearUser(currentUser.id);
    }
    setUser(null);
    setSyncState(null);
    setUnauthScreen("auth");
  }

  if (!user) {
    if (unauthScreen === "landing") {
      return <LandingPage onLogin={() => setUnauthScreen("auth")} />;
    }
    return (
      <AuthScreen
        authApi={authApi}
        onBack={() => setUnauthScreen("landing")}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (bootError) {
    return (
      <div className="loading-shell">
        <div className="loading-card">
          <p className="alert-error" role="alert">
            {bootError}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void handleLogout()}>
            Return to login
          </button>
        </div>
      </div>
    );
  }

  if (loading || !syncState) {
    return (
      <div className="workspace-shell" aria-busy="true" aria-label="Restoring your session">
        <header className="top-bar">
          <div className="top-bar-left">
            <div className="brand-lockup">
              <span className="brand-glyph" aria-hidden="true" />
              <span className="brand-mark">StateSync</span>
            </div>
            <span className="skeleton-pill" />
          </div>
          <div className="top-bar-right">
            <span className="skeleton-pill" />
          </div>
        </header>
        <main className="workspace-grid">
          <aside className="note-list-rail">
            <div className="skeleton-block skeleton-w-60" />
            <div className="skeleton-block skeleton-h-48" />
            <div className="skeleton-block skeleton-h-48" />
          </aside>
          <section className="editor-pane">
            <div className="editor-sheet">
              <div className="editor-chrome">
                <div className="skeleton-block skeleton-title" />
                <div className="skeleton-block skeleton-w-85" />
                <div className="skeleton-block skeleton-w-70" />
                <div className="skeleton-block skeleton-w-90" />
              </div>
            </div>
          </section>
          <aside className="side-strip">
            <div className="skeleton-block skeleton-h-48" />
            <div className="skeleton-block skeleton-h-48" />
          </aside>
        </main>
      </div>
    );
  }

  const sync = syncRef.current;
  const openNote = syncState.notes.find((n) => n.id === syncState.session.openNoteId) ?? null;
  const isOffline = syncState.manualOffline || !syncState.browserOnline;

  function confirmPendingRename() {
    if (!sync || !openNote || syncState?.session.pendingAction?.type !== "rename") return;
    const nextTitle = syncState.session.pendingAction.draftTitle.trim() || "Untitled note";
    sync.updateNoteDraft(openNote.id, { title: nextTitle }, { pendingAction: null });
  }

  function discardPendingRename() {
    sync?.updateSession({ pendingAction: null });
  }

  return (
    <div className="workspace-shell">
      <TopBar
        email={user.email}
        status={syncState.status}
        manualOffline={syncState.manualOffline}
        browserOnline={syncState.browserOnline}
        pendingCount={syncState.pendingCount}
        restoredFromServer={syncState.restoredFromServer && !bannerDismissed}
        restoredDeviceName={syncState.restoredDeviceName}
        onDismissBanner={() => setBannerDismissed(true)}
        onToggleOffline={() => void sync?.setManualOffline(!syncState.manualOffline)}
        onLogout={() => void handleLogout()}
      />

      <main className="workspace-grid">
        <NoteList
          notes={syncState.notes}
          openNoteId={syncState.session.openNoteId}
          disabledNewNote={isOffline}
          onSelectNote={(noteId) => sync?.selectNote(noteId)}
          onCreateNote={() => void sync?.createNote("Untitled note")}
        />

        <NoteEditor
          note={openNote}
          session={syncState.session}
          restoreToken={syncState.restoreVersion}
          conflict={syncState.conflict}
          busy={syncState.status === "saving"}
          isOffline={isOffline}
          pendingCount={syncState.pendingCount}
          onCreateNote={() => void sync?.createNote("Untitled note")}
          onUpdateNote={(noteId, changes, sessionUpdates) =>
            sync?.updateNoteDraft(noteId, changes, sessionUpdates)
          }
          onUpdateSession={(updates) => sync?.updateSession(updates)}
          onResolveConflict={(choice) => void sync?.resolveConflict(choice)}
        />

        <SideStrip
          session={syncState.session}
          openNote={openNote}
          pendingCount={syncState.pendingCount}
          isOffline={isOffline}
          errorMessage={syncState.errorMessage}
          onConfirmRename={confirmPendingRename}
          onDiscardRename={discardPendingRename}
        />
      </main>
    </div>
  );
}
