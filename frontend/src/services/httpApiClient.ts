import type { AuthApi, AuthStorage, WorkspaceApi } from "../ports";
import type {
  AuthResult,
  BootstrapResult,
  ConflictDetails,
  CreateNoteCommand,
  NoteRecord,
  SaveCommand,
  SaveOutcome,
  SessionRecord,
} from "../types";

export class HttpApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpApiError";
  }
}

export class NetworkUnavailableError extends Error {
  constructor(message = "Network is unreachable.") {
    super(message);
    this.name = "NetworkUnavailableError";
  }
}

interface ErrorPayload {
  error?: {
    code?: string;
    message?: string;
    conflict?: ConflictDetails;
  };
}

const API_BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_URL ?? "";

async function parseJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function fetchOrNetworkError(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    throw new NetworkUnavailableError(error instanceof Error ? error.message : "Network error");
  }
}

export class HttpAuthApi implements AuthApi {
  async register(email: string, password: string): Promise<AuthResult> {
    const response = await fetchOrNetworkError(`${API_BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await parseJsonSafe(response)) as (AuthResult & ErrorPayload) | null;
    if (!response.ok) {
      throw new HttpApiError(
        response.status,
        data?.error?.code ?? "register_failed",
        data?.error?.message ?? "Could not create account.",
      );
    }
    return data as AuthResult;
  }

  async login(email: string, password: string): Promise<AuthResult> {
    const response = await fetchOrNetworkError(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await parseJsonSafe(response)) as (AuthResult & ErrorPayload) | null;
    if (!response.ok) {
      throw new HttpApiError(
        response.status,
        data?.error?.code ?? "login_failed",
        data?.error?.message ?? "Could not sign in.",
      );
    }
    return data as AuthResult;
  }
}

export class HttpWorkspaceApi implements WorkspaceApi {
  constructor(private readonly storage: AuthStorage) {}

  private authHeaders(withJson = false): Record<string, string> {
    const token = this.storage.getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (withJson) headers["Content-Type"] = "application/json";
    return headers;
  }

  async bootstrap(): Promise<BootstrapResult> {
    const response = await fetchOrNetworkError(`${API_BASE}/api/bootstrap`, {
      method: "GET",
      headers: this.authHeaders(false),
    });
    const data = (await parseJsonSafe(response)) as (BootstrapResult & ErrorPayload) | null;
    if (!response.ok) {
      throw new HttpApiError(
        response.status,
        data?.error?.code ?? "bootstrap_failed",
        data?.error?.message ?? "Failed to load account session.",
      );
    }
    return data as BootstrapResult;
  }

  async createNote(input: CreateNoteCommand): Promise<NoteRecord> {
    const response = await fetchOrNetworkError(`${API_BASE}/api/notes`, {
      method: "POST",
      headers: this.authHeaders(true),
      body: JSON.stringify(input),
    });
    const data = (await parseJsonSafe(response)) as ({ note: NoteRecord } & ErrorPayload) | null;
    if (!response.ok || !data?.note) {
      throw new HttpApiError(
        response.status,
        data?.error?.code ?? "create_note_failed",
        data?.error?.message ?? "Failed to create note.",
      );
    }
    return data.note;
  }

  async saveSession(command: SaveCommand, options?: { keepalive?: boolean }): Promise<SaveOutcome> {
    const response = await fetchOrNetworkError(`${API_BASE}/api/session`, {
      method: "PUT",
      headers: this.authHeaders(true),
      body: JSON.stringify(command),
      keepalive: Boolean(options?.keepalive),
    });
    const data = (await parseJsonSafe(response)) as ({ note: NoteRecord | null; session: SessionRecord } & ErrorPayload) | null;
    if (response.status === 409 && data?.error?.code === "conflict" && data.error.conflict) {
      return {
        ok: false,
        reason: "conflict",
        conflict: data.error.conflict,
      };
    }
    if (!response.ok || !data) {
      throw new HttpApiError(
        response.status,
        data?.error?.code ?? "save_failed",
        data?.error?.message ?? "Failed to save session.",
      );
    }
    return {
      ok: true,
      note: data.note ?? null,
      session: data.session,
    };
  }
}
