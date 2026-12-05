export type WorkflowStage = "drafting" | "reviewing" | "ready";

export type FocusField = "title" | "body" | "scratch";

export interface PendingAction {
  type: "rename";
  draftTitle: string;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
}

export interface PublicUser {
  id: string;
  email: string;
}

export interface NoteRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  workflowStage: WorkflowStage;
  revision: number;
  updatedAt: string;
}

export interface SessionRecord {
  userId: string;
  deviceName: string;
  openNoteId: string | null;
  selectionStart: number;
  selectionEnd: number;
  scrollTop: number;
  focusField: FocusField | null;
  scratchExpression: string;
  pendingAction: PendingAction | null;
  updatedAt: string;
}

export interface SessionInput {
  deviceName: string;
  openNoteId: string | null;
  selectionStart: number;
  selectionEnd: number;
  scrollTop: number;
  focusField: FocusField | null;
  scratchExpression: string;
  pendingAction: PendingAction | null;
}

export type ConflictChoice = "keep-mine" | "keep-theirs" | "keep-both";

export interface SaveCommand {
  noteId: string | null;
  baseRevision: number | null;
  patch: string;
  title: string | null;
  workflowStage: WorkflowStage | null;
  resolution: { choice: ConflictChoice; localBody: string } | null;
  session: SessionInput;
}

export interface CreateNoteCommand {
  title: string;
  body: string;
  workflowStage: WorkflowStage;
}
