import { useLayoutEffect, useRef, type ChangeEvent, type UIEvent } from "react";
import type { ConflictState } from "../services/sessionSync";
import type { ConflictChoice, FocusField, NoteRecord, PendingAction, SessionInput, WorkflowStage } from "../types";
import { ConflictPanel } from "./ConflictPanel";
import { CheckIcon, CloseIcon, PencilIcon, PlusIcon, WifiOffIcon } from "./Icons";

interface NoteEditorProps {
  note: NoteRecord | null;
  session: SessionInput;
  restoreToken: number;
  conflict: ConflictState | null;
  busy: boolean;
  isOffline: boolean;
  pendingCount: number;
  onCreateNote: () => void;
  onUpdateNote: (
    noteId: string,
    changes: Partial<Pick<NoteRecord, "title" | "body" | "workflowStage">>,
    sessionUpdates?: Partial<SessionInput>,
  ) => void;
  onUpdateSession: (updates: Partial<SessionInput>) => void;
  onResolveConflict: (choice: ConflictChoice) => void;
}

const STAGES: { value: WorkflowStage; label: string }[] = [
  { value: "drafting", label: "Drafting" },
  { value: "reviewing", label: "Reviewing" },
  { value: "ready", label: "Ready" },
];

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function NoteEditor({
  note,
  session,
  restoreToken,
  conflict,
  busy,
  isOffline,
  pendingCount,
  onCreateNote,
  onUpdateNote,
  onUpdateSession,
  onResolveConflict,
}: NoteEditorProps) {
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastRestoredRef = useRef<number>(0);
  const restoringUntilRef = useRef<number>(0);
  const latestRestoreDataRef = useRef({ note, session });
  latestRestoreDataRef.current = { note, session };

  // Restore focus, exact selection range, and scrollTop once when a session is loaded/restored.
  useLayoutEffect(() => {
    const currentNote = latestRestoreDataRef.current.note;
    if (!currentNote || restoreToken === 0 || restoreToken === lastRestoredRef.current) return;

    let raf2: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const raf1 = requestAnimationFrame(() => {
      const { note: targetNote, session: targetSession } = latestRestoreDataRef.current;
      const textarea = bodyTextareaRef.current;
      const titleInput = titleInputRef.current;
      if (!targetNote || (!textarea && !titleInput)) return;

      lastRestoredRef.current = restoreToken;
      restoringUntilRef.current = performance.now() + 300;
      const clampedStart = Math.min(targetSession.selectionStart, targetNote.body.length);
      const clampedEnd = Math.min(targetSession.selectionEnd, targetNote.body.length);
      const savedScrollTop = targetSession.scrollTop;
      const targetField: FocusField = targetSession.focusField ?? "body";

      const hasDocumentFocus = typeof document === "undefined" || document.hasFocus();

      if (targetField === "title" && titleInput) {
        if (hasDocumentFocus) {
          titleInput.focus({ preventScroll: true });
        }
        if (textarea) {
          textarea.setSelectionRange(clampedStart, clampedEnd);
          textarea.scrollTop = savedScrollTop;
        }
        return;
      }

      if (textarea) {
        if (savedScrollTop > 0) {
          textarea.setSelectionRange(clampedStart, clampedEnd);
          if (hasDocumentFocus) {
            textarea.focus({ preventScroll: true });
          }
          textarea.scrollTop = savedScrollTop;
          raf2 = requestAnimationFrame(() => {
            textarea.scrollTop = savedScrollTop;
          });
          timerId = setTimeout(() => {
            if (textarea.scrollHeight > textarea.clientHeight) {
              textarea.scrollTop = savedScrollTop;
            }
          }, 60);
        } else {
          if (hasDocumentFocus) {
            textarea.focus();
          }
          textarea.setSelectionRange(clampedStart, clampedEnd);
        }
      }
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2 !== null) cancelAnimationFrame(raf2);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [restoreToken, note?.id]);

  if (!note) {
    return (
      <section className="editor-pane empty-editor">
        <div className="empty-editor-card">
          <h2>Your notepad is empty</h2>
          <p>
            Create a note to start writing. Your open note, cursor position, scroll offset, workflow stage, and unfinished renames stay synced to your account.
          </p>
          <button type="button" className="btn-primary btn-with-icon" onClick={onCreateNote} disabled={isOffline}>
            <PlusIcon />
            <span>{isOffline ? "Go online to create a note" : "Create your first note"}</span>
          </button>
        </div>
      </section>
    );
  }

  const renameDraft: PendingAction | null =
    session.pendingAction?.type === "rename" ? session.pendingAction : null;
  const wordCount = countWords(note.body);
  const charCount = note.body.length;

  function handleBodyChange(e: ChangeEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    onUpdateNote(
      note!.id,
      { body: el.value },
      {
        selectionStart: el.selectionStart ?? 0,
        selectionEnd: el.selectionEnd ?? 0,
        scrollTop: Math.round(el.scrollTop),
        focusField: "body",
      },
    );
  }

  function handleSelectionChange() {
    if (performance.now() < restoringUntilRef.current) return;
    const el = bodyTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const scrollTop = Math.round(el.scrollTop);
    if (
      start !== session.selectionStart ||
      end !== session.selectionEnd ||
      scrollTop !== session.scrollTop ||
      session.focusField !== "body"
    ) {
      onUpdateSession({
        selectionStart: start,
        selectionEnd: end,
        scrollTop,
        focusField: "body",
      });
    }
  }

  function handleScroll(e: UIEvent<HTMLTextAreaElement>) {
    if (performance.now() < restoringUntilRef.current) return;
    const scrollTop = Math.round(e.currentTarget.scrollTop);
    if (scrollTop !== session.scrollTop) {
      onUpdateSession({ scrollTop });
    }
  }

  function startRename() {
    onUpdateSession({
      pendingAction: {
        type: "rename",
        draftTitle: note!.title,
      },
    });
  }

  function confirmRename() {
    if (!renameDraft) return;
    const nextTitle = renameDraft.draftTitle.trim() || "Untitled note";
    onUpdateNote(
      note!.id,
      { title: nextTitle },
      { pendingAction: null },
    );
  }

  function cancelRename() {
    onUpdateSession({ pendingAction: null });
  }

  return (
    <section className="editor-pane">
      <div className="editor-sheet">
        <div className="editor-chrome">
          {isOffline && (
            <div className="offline-banner" role="status">
              <WifiOffIcon className="inline-icon" />
              <span>
                Offline mode active.{" "}
                {pendingCount > 0
                  ? `This device has ${pendingCount} queued save${pendingCount === 1 ? "" : "s"} ahead of the server.`
                  : "Edits are saved on this device and will sync when you reconnect."}
              </span>
            </div>
          )}

          {conflict && conflict.noteId === note.id && (
            <ConflictPanel conflict={conflict} busy={busy} onResolve={onResolveConflict} />
          )}

          <div className="editor-header">
            <div className="title-row">
              <input
                ref={titleInputRef}
                type="text"
                className="note-title-input"
                value={note.title}
                placeholder="Untitled note"
                aria-label="Note title"
                onFocus={() => onUpdateSession({ focusField: "title" })}
                onChange={(e) => onUpdateNote(note.id, { title: e.target.value }, { focusField: "title" })}
              />
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={startRename}
              >
                <PencilIcon width={12} height={12} />
                <span>Rename</span>
              </button>
            </div>

            <div className="stage-control" role="group" aria-label="Workflow stage">
              {STAGES.map((stage) => (
                <button
                  key={stage.value}
                  type="button"
                  className={`stage-btn ${note.workflowStage === stage.value ? "is-active" : ""}`}
                  aria-pressed={note.workflowStage === stage.value}
                  onClick={() => onUpdateNote(note.id, { workflowStage: stage.value })}
                >
                  {stage.label}
                </button>
              ))}
            </div>
          </div>

          {renameDraft && (
            <div className="rename-dialog" role="dialog" aria-label="Rename note">
              <span className="rename-label">Rename draft</span>
              <input
                type="text"
                className="text-input rename-input"
                value={renameDraft.draftTitle}
                placeholder="Enter new note title..."
                aria-label="Draft note title"
                onChange={(e) =>
                  onUpdateSession({
                    pendingAction: { type: "rename", draftTitle: e.target.value },
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    confirmRename();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    cancelRename();
                  }
                }}
              />
              <button type="button" className="btn-primary btn-sm btn-with-icon" onClick={confirmRename}>
                <CheckIcon width={12} height={12} />
                <span>Apply</span>
              </button>
              <button type="button" className="btn-quiet btn-sm btn-with-icon" onClick={cancelRename}>
                <CloseIcon width={12} height={12} />
                <span>Cancel</span>
              </button>
            </div>
          )}
        </div>

        <textarea
          ref={bodyTextareaRef}
          className="note-body-textarea"
          aria-label="Note body"
          value={note.body}
          placeholder="Start writing..."
          onChange={handleBodyChange}
          onSelect={handleSelectionChange}
          onClick={handleSelectionChange}
          onKeyUp={handleSelectionChange}
          onScroll={handleScroll}
          onFocus={() => {
            if (session.focusField !== "body") {
              onUpdateSession({ focusField: "body" });
            }
          }}
        />

        <footer className="editor-footer">
          <span>
            {wordCount} {wordCount === 1 ? "word" : "words"} · {charCount} {charCount === 1 ? "char" : "chars"}
          </span>
          <span>Revision {note.revision}</span>
        </footer>
      </div>
    </section>
  );
}
