import type {
  AuthResult,
  BootstrapResult,
  CreateNoteCommand,
  LocalWorkspaceSnapshot,
  NoteRecord,
  PublicUser,
  QueuedSaveItem,
  SaveCommand,
  SaveOutcome,
} from "./types";

export interface AuthApi {
  register(email: string, password: string): Promise<AuthResult>;
  login(email: string, password: string): Promise<AuthResult>;
}

export interface WorkspaceApi {
  bootstrap(): Promise<BootstrapResult>;
  createNote(input: CreateNoteCommand): Promise<NoteRecord>;
  saveSession(command: SaveCommand, options?: { keepalive?: boolean }): Promise<SaveOutcome>;
}

export interface AuthStorage {
  getToken(): string | null;
  getUser(): PublicUser | null;
  setAuth(token: string, user: PublicUser): void;
  clearAuth(): void;
  getDeviceName(): string;
}

export interface LocalStore {
  loadSnapshot(userId: string): Promise<LocalWorkspaceSnapshot | null>;
  saveSnapshot(snapshot: LocalWorkspaceSnapshot): Promise<void>;
  getQueue(userId: string): Promise<QueuedSaveItem[]>;
  enqueue(userId: string, item: QueuedSaveItem): Promise<void>;
  shiftQueue(userId: string, id: string): Promise<void>;
  replaceQueue(userId: string, items: QueuedSaveItem[]): Promise<void>;
  clearUser(userId: string): Promise<void>;
}
