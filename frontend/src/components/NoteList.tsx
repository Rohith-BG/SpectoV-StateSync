import type { NoteRecord, WorkflowStage } from "../types";
import { PlusIcon } from "./Icons";

interface NoteListProps {
  notes: NoteRecord[];
  openNoteId: string | null;
  disabledNewNote: boolean;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void;
}

const STAGE_LABELS: Record<WorkflowStage, string> = {
  drafting: "Drafting",
  reviewing: "Reviewing",
  ready: "Ready",
};

function snippetOf(body: string): string {
  const firstLine = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine ?? "Empty note";
}

export function NoteList({
  notes,
  openNoteId,
  disabledNewNote,
  onSelectNote,
  onCreateNote,
}: NoteListProps) {
  return (
    <aside className="note-list-rail" aria-label="Notes">
      <div className="rail-header">
        <div className="rail-title-group">
          <h2 className="rail-title">Notes</h2>
          <span className="rail-count">{notes.length}</span>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm btn-with-icon"
          onClick={onCreateNote}
          disabled={disabledNewNote}
          title={disabledNewNote ? "Go online to create a new note" : "Create a new note"}
        >
          <PlusIcon width={12} height={12} />
          <span>New note</span>
        </button>
      </div>

      {notes.length === 0 ? (
        <div className="empty-list-copy">
          No notes yet. Create your first note to begin a synced session.
        </div>
      ) : (
        <ul className="note-list">
          {notes.map((note) => {
            const isSelected = note.id === openNoteId;
            const titleText = note.title.trim() || "Untitled note";
            return (
              <li key={note.id}>
                <button
                  type="button"
                  title={titleText}
                  aria-current={isSelected ? "true" : undefined}
                  className={`note-list-item ${isSelected ? "is-selected" : ""}`}
                  onClick={() => onSelectNote(note.id)}
                >
                  <span className="note-item-title">{titleText}</span>
                  <span className="note-item-snippet">{snippetOf(note.body)}</span>
                  <span className="note-item-meta">
                    <span className={`stage-tag stage-${note.workflowStage}`}>
                      {STAGE_LABELS[note.workflowStage]}
                    </span>
                    <span className="rev-tag">r{note.revision}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
