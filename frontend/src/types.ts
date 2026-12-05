export type WorkflowStage = "drafting" | "reviewing" | "ready";

export type FocusField = "title" | "body" | "scratch";

export interface PendingAction {
  type: "rename";
  draftTitle: string;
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

export interface ConflictDetails {
  noteId: string;
  baseRevision: number | null;
  serverRevision: number;
  serverTitle: string;
  serverBody: string;
  serverWorkflowStage: WorkflowStage;
}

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

export interface AuthResult {
  token: string;
  user: PublicUser;
}

export interface BootstrapResult {
  user: PublicUser;
  notes: NoteRecord[];
  session: SessionRecord | null;
}

export interface SaveSuccess {
  ok: true;
  note: NoteRecord | null;
  session: SessionRecord;
}

export interface SaveConflict {
  ok: false;
  reason: "conflict";
  conflict: ConflictDetails;
}

export type SaveOutcome = SaveSuccess | SaveConflict;

export interface AckedNoteState {
  title: string;
  body: string;
  workflowStage: WorkflowStage;
  revision: number;
}

export interface QueuedSaveItem {
  id: string;
  createdAt: string;
  noteId: string | null;
  baseRevision: number | null;
  patch: string;
  title: string | null;
  workflowStage: WorkflowStage | null;
  localBody: string;
  chainedFromPrevious: boolean;
  session: SessionInput;
}

export interface LocalWorkspaceSnapshot {
  userId: string;
  user: PublicUser;
  notes: NoteRecord[];
  session: SessionInput;
  ackedNotes: Record<string, AckedNoteState>;
  hasUnackedLocalState?: boolean;
  updatedAt: string;
}
