import mongoose, { Schema, type InferSchemaType } from "mongoose";
import type { CreateNoteCommand, NoteRecord, SessionInput, SessionRecord, UserRecord, WorkflowStage } from "../domain/types.js";
import type { NoteStore } from "./noteStore.js";
import type { SessionStore } from "./sessionStore.js";
import type { UserStore } from "./userStore.js";

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true },
);

const noteSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    title: { type: String, default: "" },
    body: { type: String, default: "" },
    workflowStage: { type: String, required: true, enum: ["drafting", "reviewing", "ready"] },
    revision: { type: Number, required: true, default: 1 },
  },
  { timestamps: true },
);

const sessionSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    deviceName: { type: String, required: true },
    openNoteId: { type: String, default: null },
    selectionStart: { type: Number, required: true },
    selectionEnd: { type: Number, required: true },
    scrollTop: { type: Number, required: true },
    focusField: { type: String, default: null },
    scratchExpression: { type: String, default: "" },
    pendingAction: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

const UserModel = mongoose.model("User", userSchema);
const NoteModel = mongoose.model("Note", noteSchema);
const SessionModel = mongoose.model("Session", sessionSchema);

type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
type NoteDoc = InferSchemaType<typeof noteSchema> & { _id: mongoose.Types.ObjectId; updatedAt: Date };

function toUser(doc: UserDoc): UserRecord {
  return { id: doc._id.toString(), email: doc.email, passwordHash: doc.passwordHash };
}

function toNote(doc: NoteDoc): NoteRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    title: doc.title,
    body: doc.body,
    workflowStage: doc.workflowStage as WorkflowStage,
    revision: doc.revision,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toSession(doc: {
  userId: string;
  deviceName: string;
  openNoteId?: string | null;
  selectionStart: number;
  selectionEnd: number;
  scrollTop: number;
  focusField?: string | null;
  scratchExpression: string;
  pendingAction?: SessionRecord["pendingAction"];
  updatedAt: Date;
}): SessionRecord {
  const focus = doc.focusField;
  return {
    userId: doc.userId,
    deviceName: doc.deviceName,
    openNoteId: doc.openNoteId ?? null,
    selectionStart: doc.selectionStart,
    selectionEnd: doc.selectionEnd,
    scrollTop: doc.scrollTop,
    focusField: focus === "title" || focus === "body" || focus === "scratch" ? focus : null,
    scratchExpression: doc.scratchExpression,
    pendingAction: doc.pendingAction?.type === "rename" ? doc.pendingAction : null,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongoUserStore implements UserStore {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ email }).exec();
    return doc ? toUser(doc) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await UserModel.findById(id).exec();
    return doc ? toUser(doc) : null;
  }

  async create(input: { email: string; passwordHash: string }): Promise<UserRecord> {
    const doc = await UserModel.create(input);
    return toUser(doc);
  }
}

export class MongoNoteStore implements NoteStore {
  async listByUser(userId: string): Promise<NoteRecord[]> {
    const docs = await NoteModel.find({ userId }).sort({ updatedAt: -1 }).exec();
    return docs.map((doc) => toNote(doc));
  }

  async findById(userId: string, noteId: string): Promise<NoteRecord | null> {
    if (!mongoose.isValidObjectId(noteId)) return null;
    const doc = await NoteModel.findOne({ _id: noteId, userId }).exec();
    return doc ? toNote(doc) : null;
  }

  async create(userId: string, input: CreateNoteCommand): Promise<NoteRecord> {
    const doc = await NoteModel.create({ userId, ...input, revision: 1 });
    return toNote(doc);
  }

  async updateIfRevision(input: {
    userId: string;
    noteId: string;
    expectedRevision: number;
    title: string;
    body: string;
    workflowStage: WorkflowStage;
  }): Promise<NoteRecord | null> {
    if (!mongoose.isValidObjectId(input.noteId)) return null;
    const doc = await NoteModel.findOneAndUpdate(
      { _id: input.noteId, userId: input.userId, revision: input.expectedRevision },
      {
        $set: { title: input.title, body: input.body, workflowStage: input.workflowStage },
        $inc: { revision: 1 },
      },
      { new: true },
    ).exec();
    return doc ? toNote(doc) : null;
  }
}

export class MongoSessionStore implements SessionStore {
  async findByUser(userId: string): Promise<SessionRecord | null> {
    const doc = await SessionModel.findOne({ userId }).exec();
    return doc ? toSession(doc) : null;
  }

  async save(userId: string, input: SessionInput): Promise<SessionRecord> {
    const doc = await SessionModel.findOneAndUpdate(
      { userId },
      { $set: { ...input, userId } },
      { new: true, upsert: true },
    ).exec();
    return toSession(doc);
  }
}
