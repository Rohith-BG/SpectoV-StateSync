import { AppError } from "../domain/errors.js";
import type {
  ConflictChoice,
  CreateNoteCommand,
  FocusField,
  PendingAction,
  SaveCommand,
  SessionInput,
  WorkflowStage,
} from "../domain/types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWorkflowStage(value: unknown): WorkflowStage {
  if (value === "drafting" || value === "reviewing" || value === "ready") {
    return value;
  }
  throw new AppError("invalid_stage", 400, "Workflow stage must be drafting, reviewing, or ready.");
}

function parseFocusField(value: unknown): FocusField | null {
  if (value === null || value === undefined) return null;
  if (value === "title" || value === "body" || value === "scratch") return value;
  throw new AppError("invalid_session", 400, "Invalid focus field.");
}

function parsePendingAction(value: unknown): PendingAction | null {
  if (value === null || value === undefined) return null;
  if (isRecord(value) && value.type === "rename" && typeof value.draftTitle === "string") {
    return { type: "rename", draftTitle: value.draftTitle };
  }
  throw new AppError("invalid_session", 400, "Invalid pending action.");
}

function parseNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

function parseSessionInput(raw: unknown): SessionInput {
  if (!isRecord(raw)) {
    throw new AppError("invalid_session", 400, "Session payload is required.");
  }
  return {
    deviceName: typeof raw.deviceName === "string" && raw.deviceName.trim() ? raw.deviceName.trim() : "Browser",
    openNoteId: typeof raw.openNoteId === "string" ? raw.openNoteId : null,
    selectionStart: parseNonNegativeInt(raw.selectionStart, 0),
    selectionEnd: parseNonNegativeInt(raw.selectionEnd, 0),
    scrollTop: parseNonNegativeInt(raw.scrollTop, 0),
    focusField: parseFocusField(raw.focusField),
    scratchExpression: typeof raw.scratchExpression === "string" ? raw.scratchExpression : "",
    pendingAction: parsePendingAction(raw.pendingAction),
  };
}

function parseConflictChoice(value: unknown): ConflictChoice {
  if (value === "keep-mine" || value === "keep-theirs" || value === "keep-both") {
    return value;
  }
  throw new AppError("invalid_resolution", 400, "Invalid conflict resolution choice.");
}

export function parseCreateNoteCommand(raw: unknown): CreateNoteCommand {
  if (!isRecord(raw)) {
    throw new AppError("invalid_note", 400, "Note payload is required.");
  }
  const title = typeof raw.title === "string" ? raw.title : "Untitled note";
  const body = typeof raw.body === "string" ? raw.body : "";
  const workflowStage = raw.workflowStage !== undefined ? parseWorkflowStage(raw.workflowStage) : "drafting";
  return { title, body, workflowStage };
}

export function parseSaveCommand(raw: unknown): SaveCommand {
  if (!isRecord(raw)) {
    throw new AppError("invalid_save", 400, "Save payload is required.");
  }

  const noteId = typeof raw.noteId === "string" && raw.noteId.length > 0 ? raw.noteId : null;
  const baseRevision =
    typeof raw.baseRevision === "number" && Number.isInteger(raw.baseRevision) && raw.baseRevision >= 1
      ? raw.baseRevision
      : null;
  const patch = typeof raw.patch === "string" ? raw.patch : "";
  const title = raw.title === null || raw.title === undefined ? null : typeof raw.title === "string" ? raw.title : null;
  const workflowStage =
    raw.workflowStage === null || raw.workflowStage === undefined
      ? null
      : parseWorkflowStage(raw.workflowStage);

  let resolution: SaveCommand["resolution"] = null;
  if (raw.resolution !== null && raw.resolution !== undefined) {
    if (!isRecord(raw.resolution) || typeof raw.resolution.localBody !== "string") {
      throw new AppError("invalid_resolution", 400, "Resolution payload is invalid.");
    }
    resolution = {
      choice: parseConflictChoice(raw.resolution.choice),
      localBody: raw.resolution.localBody,
    };
  }

  return {
    noteId,
    baseRevision,
    patch,
    title,
    workflowStage,
    resolution,
    session: parseSessionInput(raw.session),
  };
}
