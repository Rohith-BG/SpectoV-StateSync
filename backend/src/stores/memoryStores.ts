import { randomUUID } from "node:crypto";
import type { CreateNoteCommand, NoteRecord, SessionInput, SessionRecord, UserRecord, WorkflowStage } from "../domain/types.js";
import type { NoteStore } from "./noteStore.js";
import type { SessionStore } from "./sessionStore.js";
import type { UserStore } from "./userStore.js";

function now(): string {
  return new Date().toISOString();
}

export class MemoryUserStore implements UserStore {
  private readonly users = new Map<string, UserRecord>();

  async findByEmail(email: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.email === email) return user;
    }
    return null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async create(input: { email: string; passwordHash: string }): Promise<UserRecord> {
    const user: UserRecord = { id: randomUUID(), email: input.email, passwordHash: input.passwordHash };
    this.users.set(user.id, user);
    return user;
  }
}

export class MemoryNoteStore implements NoteStore {
  private readonly notes = new Map<string, NoteRecord>();

  async listByUser(userId: string): Promise<NoteRecord[]> {
    return [...this.notes.values()]
      .filter((note) => note.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findById(userId: string, noteId: string): Promise<NoteRecord | null> {
    const note = this.notes.get(noteId);
    if (!note || note.userId !== userId) return null;
    return note;
  }

  async create(userId: string, input: CreateNoteCommand): Promise<NoteRecord> {
    const note: NoteRecord = {
      id: randomUUID(),
      userId,
      title: input.title,
      body: input.body,
      workflowStage: input.workflowStage,
      revision: 1,
      updatedAt: now(),
    };
    this.notes.set(note.id, note);
    return note;
  }

  async updateIfRevision(input: {
    userId: string;
    noteId: string;
    expectedRevision: number;
    title: string;
    body: string;
    workflowStage: WorkflowStage;
  }): Promise<NoteRecord | null> {
    const note = await this.findById(input.userId, input.noteId);
    if (!note || note.revision !== input.expectedRevision) return null;
    const next: NoteRecord = {
      ...note,
      title: input.title,
      body: input.body,
      workflowStage: input.workflowStage,
      revision: note.revision + 1,
      updatedAt: now(),
    };
    this.notes.set(note.id, next);
    return next;
  }
}

export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  async findByUser(userId: string): Promise<SessionRecord | null> {
    return this.sessions.get(userId) ?? null;
  }

  async save(userId: string, input: SessionInput): Promise<SessionRecord> {
    const session: SessionRecord = { userId, ...input, updatedAt: now() };
    this.sessions.set(userId, session);
    return session;
  }
}
