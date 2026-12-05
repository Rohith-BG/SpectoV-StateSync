import { conflictResolvers, type ConflictResolver } from "../domain/conflictResolution.js";
import { AppError } from "../domain/errors.js";
import type { PatchMerger } from "../domain/patchMerger.js";
import type {
  ConflictChoice,
  CreateNoteCommand,
  NoteRecord,
  PublicUser,
  SaveCommand,
  SessionRecord,
  WorkflowStage,
} from "../domain/types.js";
import type { NoteStore } from "../stores/noteStore.js";
import type { SessionStore } from "../stores/sessionStore.js";

export interface ConflictDetails {
  noteId: string;
  baseRevision: number | null;
  serverRevision: number;
  serverTitle: string;
  serverBody: string;
  serverWorkflowStage: WorkflowStage;
}

export class ConflictError extends AppError {
  constructor(public readonly conflict: ConflictDetails) {
    super("conflict", 409, "Another device changed the same sentences. Choose which version to keep.");
    this.name = "ConflictError";
  }
}

export interface BootstrapResult {
  user: PublicUser;
  notes: NoteRecord[];
  session: SessionRecord | null;
}

export interface SaveResult {
  note: NoteRecord | null;
  session: SessionRecord;
}

export interface SessionServiceDeps {
  notes: NoteStore;
  sessions: SessionStore;
  merger: PatchMerger;
  resolvers?: Record<ConflictChoice, ConflictResolver>;
}

function toConflict(note: NoteRecord, baseRevision: number | null): ConflictError {
  return new ConflictError({
    noteId: note.id,
    baseRevision,
    serverRevision: note.revision,
    serverTitle: note.title,
    serverBody: note.body,
    serverWorkflowStage: note.workflowStage,
  });
}

export class SessionService {
  private readonly resolvers: Record<ConflictChoice, ConflictResolver>;

  constructor(private readonly deps: SessionServiceDeps) {
    this.resolvers = deps.resolvers ?? conflictResolvers;
  }

  async bootstrap(user: PublicUser): Promise<BootstrapResult> {
    const [notes, session] = await Promise.all([
      this.deps.notes.listByUser(user.id),
      this.deps.sessions.findByUser(user.id),
    ]);
    return { user, notes, session };
  }

  async createNote(userId: string, input: CreateNoteCommand): Promise<NoteRecord> {
    return this.deps.notes.create(userId, {
      title: input.title.trim() || "Untitled note",
      body: input.body,
      workflowStage: input.workflowStage,
    });
  }

  async save(userId: string, command: SaveCommand): Promise<SaveResult> {
    if (command.noteId === null) {
      const session = await this.deps.sessions.save(userId, command.session);
      return { note: null, session };
    }

    const existing = await this.deps.notes.findById(userId, command.noteId);
    if (!existing) {
      throw new AppError("note_not_found", 404, "Note not found.");
    }

    const nextTitle = command.title !== null ? command.title : existing.title;
    const nextStage = command.workflowStage !== null ? command.workflowStage : existing.workflowStage;

    if (command.resolution !== null) {
      const resolve = this.resolvers[command.resolution.choice];
      if (!resolve) {
        throw new AppError("invalid_resolution", 400, "Unknown conflict resolution choice.");
      }

      const expectedRevision = command.baseRevision ?? existing.revision;
      if (expectedRevision !== existing.revision) {
        throw toConflict(existing, command.baseRevision);
      }

      const resolvedBody = resolve({
        localBody: command.resolution.localBody,
        serverBody: existing.body,
      });

      const updated = await this.deps.notes.updateIfRevision({
        userId,
        noteId: existing.id,
        expectedRevision,
        title: nextTitle,
        body: resolvedBody,
        workflowStage: nextStage,
      });

      if (!updated) {
        const latest = await this.deps.notes.findById(userId, existing.id);
        if (!latest) throw new AppError("note_not_found", 404, "Note not found.");
        throw toConflict(latest, command.baseRevision);
      }

      const session = await this.deps.sessions.save(userId, command.session);
      return { note: updated, session };
    }

    const merged = this.deps.merger.apply(command.patch, existing.body);
    if (!merged.clean) {
      throw toConflict(existing, command.baseRevision);
    }

    const noteChanged =
      nextTitle !== existing.title ||
      merged.body !== existing.body ||
      nextStage !== existing.workflowStage;

    if (!noteChanged) {
      const session = await this.deps.sessions.save(userId, command.session);
      return { note: existing, session };
    }

    const updated = await this.deps.notes.updateIfRevision({
      userId,
      noteId: existing.id,
      expectedRevision: existing.revision,
      title: nextTitle,
      body: merged.body,
      workflowStage: nextStage,
    });

    if (!updated) {
      const latest = await this.deps.notes.findById(userId, existing.id);
      if (!latest) throw new AppError("note_not_found", 404, "Note not found.");
      throw toConflict(latest, command.baseRevision);
    }

    const session = await this.deps.sessions.save(userId, command.session);
    return { note: updated, session };
  }
}
