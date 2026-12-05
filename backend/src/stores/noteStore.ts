import type { CreateNoteCommand, NoteRecord, WorkflowStage } from "../domain/types.js";

export interface NoteStore {
  listByUser(userId: string): Promise<NoteRecord[]>;
  findById(userId: string, noteId: string): Promise<NoteRecord | null>;
  create(userId: string, input: CreateNoteCommand): Promise<NoteRecord>;
  updateIfRevision(input: {
    userId: string;
    noteId: string;
    expectedRevision: number;
    title: string;
    body: string;
    workflowStage: WorkflowStage;
  }): Promise<NoteRecord | null>;
}
