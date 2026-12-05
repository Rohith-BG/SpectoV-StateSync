import { createPatch } from "../domain/patchBuilder";
import type { LocalStore, WorkspaceApi } from "../ports";
import type {
  AckedNoteState,
  ConflictChoice,
  ConflictDetails,
  LocalWorkspaceSnapshot,
  NoteRecord,
  PublicUser,
  QueuedSaveItem,
  SaveCommand,
  SessionInput,
  WorkflowStage,
} from "../types";
import { HttpApiError, NetworkUnavailableError } from "./httpApiClient";

export type SyncStatus =
  | "saved"
  | "saving"
  | "dirty"
  | "offline"
  | "conflict"
  | "error";

export interface ConflictState {
  noteId: string;
  localBody: string;
  details: ConflictDetails;
}

export interface SyncViewState {
  notes: NoteRecord[];
  session: SessionInput;
  status: SyncStatus;
  manualOffline: boolean;
  browserOnline: boolean;
  pendingCount: number;
  conflict: ConflictState | null;
  errorMessage: string | null;
  lastSavedAt: string | null;
  restoredFromServer: boolean;
  restoredDeviceName: string | null;
  restoreVersion: number;
}

export interface SessionSyncOptions {
  user: PublicUser;
  deviceName: string;
  api: WorkspaceApi;
  localStore: LocalStore;
  debounceMs?: number;
  intervalMs?: number;
  onUnauthorized?: () => void;
}

function emptySession(deviceName: string): SessionInput {
  return {
    deviceName,
    openNoteId: null,
    selectionStart: 0,
    selectionEnd: 0,
    scrollTop: 0,
    focusField: null,
    scratchExpression: "",
    pendingAction: null,
  };
}

function toAckedMap(notes: NoteRecord[]): Record<string, AckedNoteState> {
  const map: Record<string, AckedNoteState> = {};
  for (const note of notes) {
    map[note.id] = {
      title: note.title,
      body: note.body,
      workflowStage: note.workflowStage,
      revision: note.revision,
    };
  }
  return map;
}

function makeQueueId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getSessionStorageSafe(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function getOrCreateTabId(): string {
  const storage = getSessionStorageSafe();
  const key = "statesync.tabId";
  const existing = storage?.getItem(key);
  if (existing) return existing;
  const created = makeQueueId();
  try {
    storage?.setItem(key, created);
  } catch {
    // ignore storage quota/privacy mode errors
  }
  return created;
}

export class SessionSync {
  private notes: NoteRecord[] = [];
  private session: SessionInput;
  private ackedNotes: Record<string, AckedNoteState> = {};
  private queuedTipNotes: Record<string, { title: string; body: string; workflowStage: WorkflowStage }> = {};
  private queue: QueuedSaveItem[] = [];

  private dirty = false;
  private inFlight = false;
  private manualOffline = false;
  private readonly tabId = getOrCreateTabId();
  private browserOnline =
    typeof navigator !== "undefined" && typeof navigator.onLine === "boolean" ? navigator.onLine : true;
  private conflict: ConflictState | null = null;
  private errorMessage: string | null = null;
  private lastSavedAt: string | null = null;
  private restoredFromServer = false;
  private restoredDeviceName: string | null = null;
  private restoreVersion = 0;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private focusSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(state: SyncViewState) => void>();
  private disposed = false;

  private readonly debounceMs: number;
  private readonly intervalMs: number;

  constructor(private readonly opts: SessionSyncOptions) {
    this.session = emptySession(opts.deviceName);
    this.debounceMs = opts.debounceMs ?? 400;
    this.intervalMs = opts.intervalMs ?? 5000;
  }

  subscribe(listener: (state: SyncViewState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SyncViewState {
    const isOffline = this.isOffline();
    let status: SyncStatus = "saved";
    if (this.conflict) {
      status = "conflict";
    } else if (isOffline) {
      status = "offline";
    } else if (this.inFlight) {
      status = "saving";
    } else if (this.errorMessage) {
      status = "error";
    } else if (this.dirty || this.queue.length > 0) {
      status = "dirty";
    }

    return {
      notes: this.notes,
      session: this.session,
      status,
      manualOffline: this.manualOffline,
      browserOnline: this.browserOnline,
      pendingCount: this.queue.length + (this.dirty ? 1 : 0),
      conflict: this.conflict,
      errorMessage: this.errorMessage,
      lastSavedAt: this.lastSavedAt,
      restoredFromServer: this.restoredFromServer,
      restoredDeviceName: this.restoredDeviceName,
      restoreVersion: this.restoreVersion,
    };
  }

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  private getManualOfflineKey(): string {
    return `statesync.manualOffline:${this.opts.user.id}`;
  }

  private getPendingSessionKey(): string {
    return `statesync.pendingSession:${this.opts.user.id}`;
  }

  private writePendingSession(): void {
    const ss = getSessionStorageSafe();
    if (!ss) return;
    try {
      ss.setItem(
        this.getPendingSessionKey(),
        JSON.stringify({ updatedAt: Date.now(), session: this.session }),
      );
    } catch {
      // ignore storage errors
    }
  }

  private readPendingSession(): { updatedAt: number; session: SessionInput } | null {
    const ss = getSessionStorageSafe();
    if (!ss) return null;
    try {
      const raw = ss.getItem(this.getPendingSessionKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { updatedAt?: number; session?: SessionInput };
      if (parsed && typeof parsed.updatedAt === "number" && parsed.session) {
        return { updatedAt: parsed.updatedAt, session: parsed.session };
      }
      return null;
    } catch {
      return null;
    }
  }

  clearPendingSession(): void {
    const ss = getSessionStorageSafe();
    try {
      ss?.removeItem(this.getPendingSessionKey());
    } catch {
      // ignore storage errors
    }
  }

  private getStorageScope(): string {
    return this.manualOffline ? `${this.opts.user.id}::manual::${this.tabId}` : this.opts.user.id;
  }

  private isOffline(): boolean {
    return this.manualOffline || !this.browserOnline;
  }

  async initialize(): Promise<void> {
    const ss = getSessionStorageSafe();
    if (ss?.getItem(this.getManualOfflineKey()) === "true") {
      this.manualOffline = true;
    }

    const scopeKey = this.getStorageScope();
    const [cachedSnapshot, cachedQueue] = await Promise.all([
      this.opts.localStore.loadSnapshot(scopeKey),
      this.opts.localStore.getQueue(scopeKey),
    ]);

    this.queue = cachedQueue;
    this.rebuildQueuedTips(cachedSnapshot?.ackedNotes ?? {});

    // If local queue has unpushed edits, restore from device first, then flush when online.
    if (cachedSnapshot && cachedQueue.length > 0) {
      this.applySnapshot(cachedSnapshot, false, null);
      this.startLifecycle();
      if (!this.isOffline()) {
        await this.flush();
        if (!this.conflict && this.queue.length === 0 && !this.dirty) {
          await this.reconcileFromServer();
        }
      }
      return;
    }

    // Otherwise try server bootstrap; fall back to local IndexedDB snapshot if offline/blocked.
    if (!this.isOffline()) {
      try {
        await this.loadFromServerBootstrap(cachedSnapshot);
        this.startLifecycle();
        return;
      } catch (error) {
        if (error instanceof HttpApiError && error.status === 401) {
          this.opts.onUnauthorized?.();
          throw error;
        }
        if (!(error instanceof NetworkUnavailableError)) {
          // Non-network error without cached fallback: rethrow if no cache
          if (!cachedSnapshot) throw error;
        }
        // Network blocked or failed: treat browser as offline and fall back to IndexedDB
        this.browserOnline = false;
      }
    }

    if (cachedSnapshot) {
      this.applySnapshot(cachedSnapshot, false, null);
      this.startLifecycle();
      return;
    }

    // No server and no cache (fresh offline start)
    this.notes = [];
    this.ackedNotes = {};
    this.session = emptySession(this.opts.deviceName);
    this.startLifecycle();
    this.emit();
  }

  private async loadFromServerBootstrap(cachedSnapshot: LocalWorkspaceSnapshot | null = null): Promise<void> {
    const boot = await this.opts.api.bootstrap();
    this.notes = boot.notes;
    this.ackedNotes = toAckedMap(boot.notes);
    this.queuedTipNotes = {};

    const serverSession = boot.session;
    const defaultNoteId = boot.notes[0]?.id ?? null;

    if (serverSession) {
      const hasOpenNote = serverSession.openNoteId && boot.notes.some((n) => n.id === serverSession.openNoteId);
      this.session = {
        deviceName: this.opts.deviceName,
        openNoteId: hasOpenNote ? serverSession.openNoteId : defaultNoteId,
        selectionStart: serverSession.selectionStart,
        selectionEnd: serverSession.selectionEnd,
        scrollTop: serverSession.scrollTop,
        focusField: serverSession.focusField ?? (hasOpenNote || defaultNoteId ? "body" : null),
        scratchExpression: serverSession.scratchExpression,
        pendingAction: serverSession.pendingAction,
      };
      this.restoredFromServer = true;
      this.restoredDeviceName = serverSession.deviceName;
    } else {
      this.session = {
        ...emptySession(this.opts.deviceName),
        openNoteId: defaultNoteId,
        focusField: defaultNoteId ? "body" : null,
      };
      this.restoredFromServer = false;
      this.restoredDeviceName = null;
    }

    this.lastSavedAt = serverSession?.updatedAt ?? null;
    this.dirty = false;

    const pending = this.readPendingSession();
    const serverUpdatedMs = serverSession?.updatedAt ? new Date(serverSession.updatedAt).getTime() : 0;
    const cachedUpdatedMs = cachedSnapshot?.updatedAt ? new Date(cachedSnapshot.updatedAt).getTime() : 0;

    if (pending && (pending.updatedAt >= serverUpdatedMs || serverSession?.deviceName === this.opts.deviceName)) {
      const pendingNoteExists =
        pending.session.openNoteId && boot.notes.some((n) => n.id === pending.session.openNoteId);
      this.session = {
        ...pending.session,
        deviceName: this.opts.deviceName,
        openNoteId: pendingNoteExists ? pending.session.openNoteId : this.session.openNoteId,
      };
      this.dirty = true;
      this.scheduleDebouncedFlush();
    } else if (cachedSnapshot?.hasUnackedLocalState && cachedUpdatedMs > serverUpdatedMs) {
      const cachedNoteExists =
        cachedSnapshot.session.openNoteId &&
        boot.notes.some((n) => n.id === cachedSnapshot.session.openNoteId);
      this.session = {
        ...cachedSnapshot.session,
        deviceName: this.opts.deviceName,
        openNoteId: cachedNoteExists ? cachedSnapshot.session.openNoteId : this.session.openNoteId,
      };
      this.dirty = true;
      this.scheduleDebouncedFlush();
    } else if (pending) {
      this.clearPendingSession();
    }

    this.restoreVersion += 1;
    await this.persistSnapshot();
    this.emit();
  }

  private applySnapshot(
    snapshot: LocalWorkspaceSnapshot,
    restoredFromServer: boolean,
    restoredDeviceName: string | null,
  ): void {
    this.notes = snapshot.notes;
    this.ackedNotes = snapshot.ackedNotes;
    this.session = {
      ...snapshot.session,
      deviceName: this.opts.deviceName,
    };
    this.restoredFromServer = restoredFromServer;
    this.restoredDeviceName = restoredDeviceName;
    this.lastSavedAt = snapshot.updatedAt;
    this.restoreVersion += 1;
    this.rebuildQueuedTips(snapshot.ackedNotes);
    this.emit();
  }

  private rebuildQueuedTips(acked: Record<string, AckedNoteState>): void {
    this.queuedTipNotes = {};
    for (const [id, state] of Object.entries(acked)) {
      this.queuedTipNotes[id] = {
        title: state.title,
        body: state.body,
        workflowStage: state.workflowStage,
      };
    }
    for (const item of this.queue) {
      if (!item.noteId) continue;
      const prev = this.queuedTipNotes[item.noteId];
      this.queuedTipNotes[item.noteId] = {
        title: item.title ?? prev?.title ?? "",
        body: item.localBody,
        workflowStage: item.workflowStage ?? prev?.workflowStage ?? "drafting",
      };
    }
  }

  private startLifecycle(): void {
    if (this.intervalTimer !== null) return;
    this.intervalTimer = setInterval(() => {
      if (this.disposed) return;
      if (!this.isOffline() && (this.dirty || this.queue.length > 0)) {
        void this.flush();
      } else if (this.isOffline() && this.dirty) {
        void this.enqueueDirtyOnly();
      }
    }, this.intervalMs);

    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnline);
      window.addEventListener("offline", this.handleOffline);
      window.addEventListener("pagehide", this.handlePageHide);
      window.addEventListener("focus", this.handleWindowFocus);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (typeof BroadcastChannel !== "undefined" && !this.channel) {
      try {
        this.channel = new BroadcastChannel("statesync-sync");
        this.channel.addEventListener("message", this.handleChannelMessage);
      } catch {
        this.channel = null;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
    if (this.focusSyncTimer) {
      clearTimeout(this.focusSyncTimer);
      this.focusSyncTimer = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleOnline);
      window.removeEventListener("offline", this.handleOffline);
      window.removeEventListener("pagehide", this.handlePageHide);
      window.removeEventListener("focus", this.handleWindowFocus);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (this.channel) {
      this.channel.removeEventListener("message", this.handleChannelMessage);
      this.channel.close();
      this.channel = null;
    }
  }

  private readonly handleOnline = (): void => {
    this.browserOnline = true;
    this.errorMessage = null;
    this.emit();
    void this.reconcileAfterReconnect();
  };

  private readonly handleOffline = (): void => {
    this.browserOnline = false;
    if (this.dirty) {
      void this.enqueueDirtyOnly();
    } else {
      this.emit();
    }
  };

  private readonly handlePageHide = (): void => {
    void this.flush({ keepalive: true });
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === "undefined") return;
    if (document.visibilityState === "hidden") {
      void this.flush({ keepalive: true });
    } else if (document.visibilityState === "visible") {
      this.scheduleViewReconcile();
    }
  };

  private readonly handleWindowFocus = (): void => {
    this.scheduleViewReconcile();
  };

  private readonly handleChannelMessage = (event: MessageEvent): void => {
    const data = event.data as { type?: string; userId?: string; senderTabId?: string } | null;
    if (
      data?.type === "server-saved" &&
      data.userId === this.opts.user.id &&
      data.senderTabId !== this.tabId
    ) {
      this.scheduleViewReconcile(10);
    }
  };

  private scheduleViewReconcile(delayMs = 80): void {
    if (this.disposed || this.isOffline() || this.dirty || this.inFlight || this.queue.length > 0 || this.conflict) {
      return;
    }
    if (this.focusSyncTimer) {
      clearTimeout(this.focusSyncTimer);
    }
    this.focusSyncTimer = setTimeout(() => {
      this.focusSyncTimer = null;
      if (!this.disposed && !this.isOffline() && !this.dirty && !this.inFlight && this.queue.length === 0 && !this.conflict) {
        void this.reconcileFromServer();
      }
    }, delayMs);
  }

  async setManualOffline(offline: boolean): Promise<void> {
    const ss = getSessionStorageSafe();
    if (offline) {
      this.manualOffline = true;
      try {
        ss?.setItem(this.getManualOfflineKey(), "true");
      } catch {
        // ignore storage errors
      }
      const scopeKey = this.getStorageScope();
      if (this.queue.length > 0) {
        await this.opts.localStore.replaceQueue(scopeKey, this.queue);
      }
      await this.persistSnapshot();
      if (this.dirty) {
        await this.enqueueDirtyOnly();
      } else {
        this.emit();
      }
    } else {
      const prevManualScope = this.getStorageScope();
      this.manualOffline = false;
      try {
        ss?.removeItem(this.getManualOfflineKey());
      } catch {
        // ignore storage errors
      }
      if (this.queue.length > 0) {
        await this.opts.localStore.replaceQueue(this.opts.user.id, this.queue);
      }
      await this.persistSnapshot();
      if (prevManualScope !== this.opts.user.id) {
        await this.opts.localStore.clearUser(prevManualScope);
      }
      this.errorMessage = null;
      this.emit();
      await this.reconcileAfterReconnect();
    }
  }

  private async reconcileAfterReconnect(): Promise<void> {
    if (this.isOffline()) return;
    if (this.dirty || this.queue.length > 0) {
      await this.flush();
    }
    if (!this.conflict && this.queue.length === 0 && !this.dirty && !this.isOffline()) {
      await this.reconcileFromServer();
    }
  }

  private async reconcileFromServer(): Promise<void> {
    try {
      const boot = await this.opts.api.bootstrap();
      if (this.disposed || this.dirty || this.queue.length > 0 || this.conflict) return;

      const notesChanged =
        boot.notes.length !== this.notes.length ||
        boot.notes.some((n, idx) => {
          const prev = this.notes[idx];
          return !prev || prev.id !== n.id || prev.revision !== n.revision || prev.updatedAt !== n.updatedAt;
        });

      const serverSession = boot.session;
      const sessionChanged =
        Boolean(serverSession) &&
        (serverSession!.updatedAt !== this.lastSavedAt ||
          serverSession!.openNoteId !== this.session.openNoteId ||
          serverSession!.scrollTop !== this.session.scrollTop ||
          serverSession!.selectionStart !== this.session.selectionStart ||
          serverSession!.selectionEnd !== this.session.selectionEnd ||
          serverSession!.focusField !== this.session.focusField ||
          JSON.stringify(serverSession!.pendingAction) !== JSON.stringify(this.session.pendingAction));

      if (!notesChanged && !sessionChanged) {
        return;
      }

      this.notes = boot.notes;
      this.ackedNotes = toAckedMap(boot.notes);
      this.queuedTipNotes = {};
      if (serverSession) {
        const hasOpenNote = serverSession.openNoteId && boot.notes.some((n) => n.id === serverSession.openNoteId);
        this.session = {
          deviceName: this.opts.deviceName,
          openNoteId: hasOpenNote ? serverSession.openNoteId : boot.notes[0]?.id ?? null,
          selectionStart: serverSession.selectionStart,
          selectionEnd: serverSession.selectionEnd,
          scrollTop: serverSession.scrollTop,
          focusField: serverSession.focusField ?? (hasOpenNote || boot.notes[0] ? "body" : null),
          scratchExpression: serverSession.scratchExpression,
          pendingAction: serverSession.pendingAction,
        };
        this.restoredFromServer = true;
        this.restoredDeviceName = serverSession.deviceName;
      }
      this.lastSavedAt = serverSession?.updatedAt ?? this.lastSavedAt;
      this.restoreVersion += 1;
      await this.persistSnapshot();
      this.emit();
    } catch (error) {
      if (error instanceof HttpApiError && error.status === 401) {
        this.opts.onUnauthorized?.();
      }
    }
  }

  async createNote(title = "Untitled note"): Promise<NoteRecord | null> {
    if (this.isOffline()) {
      this.errorMessage = "Reconnect to create a new note.";
      this.emit();
      return null;
    }

    try {
      const created = await this.opts.api.createNote({
        title,
        body: "",
        workflowStage: "drafting",
      });
      this.notes = [created, ...this.notes];
      this.ackedNotes[created.id] = {
        title: created.title,
        body: created.body,
        workflowStage: created.workflowStage,
        revision: created.revision,
      };
      this.updateSessionAndMarkDirty({
        openNoteId: created.id,
        selectionStart: 0,
        selectionEnd: 0,
        scrollTop: 0,
        focusField: "body",
        pendingAction: null,
      });
      return created;
    } catch (error) {
      if (error instanceof NetworkUnavailableError) {
        this.browserOnline = false;
        this.errorMessage = "Network unavailable. Try again when online.";
      } else if (error instanceof HttpApiError && error.status === 401) {
        this.opts.onUnauthorized?.();
      } else {
        this.errorMessage = error instanceof Error ? error.message : "Could not create note.";
      }
      this.emit();
      return null;
    }
  }

  selectNote(noteId: string): void {
    if (this.session.openNoteId === noteId) return;
    this.updateSessionAndMarkDirty({
      openNoteId: noteId,
      selectionStart: 0,
      selectionEnd: 0,
      scrollTop: 0,
      focusField: "body",
      pendingAction: null,
    });
  }

  updateNoteDraft(
    noteId: string,
    changes: Partial<Pick<NoteRecord, "title" | "body" | "workflowStage">>,
    sessionUpdates?: Partial<SessionInput>,
  ): void {
    this.notes = this.notes.map((note) => (note.id === noteId ? { ...note, ...changes } : note));
    if (sessionUpdates) {
      this.session = { ...this.session, ...sessionUpdates, deviceName: this.opts.deviceName };
    }
    this.markDirty();
  }

  updateSession(updates: Partial<SessionInput>): void {
    this.session = {
      ...this.session,
      ...updates,
      deviceName: this.opts.deviceName,
    };
    this.markDirty();
  }

  private markDirty(): void {
    this.dirty = true;
    this.errorMessage = null;
    this.writePendingSession();
    void this.persistSnapshot();
    this.scheduleDebouncedFlush();
    this.emit();
  }

  private scheduleDebouncedFlush(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.isOffline()) {
        void this.enqueueDirtyOnly();
      } else {
        void this.flush();
      }
    }, this.debounceMs);
  }

  private async persistSnapshot(): Promise<void> {
    const snapshot: LocalWorkspaceSnapshot = {
      userId: this.getStorageScope(),
      user: this.opts.user,
      notes: this.notes,
      session: this.session,
      ackedNotes: this.ackedNotes,
      hasUnackedLocalState: this.dirty || this.inFlight || this.queue.length > 0,
      updatedAt: new Date().toISOString(),
    };
    await this.opts.localStore.saveSnapshot(snapshot);
  }

  private buildQueuedItemFromDirty(): QueuedSaveItem | null {
    const noteId = this.session.openNoteId;
    const sessionCopy: SessionInput = {
      ...this.session,
      pendingAction: this.session.pendingAction ? { ...this.session.pendingAction } : null,
    };

    if (!noteId) {
      return {
        id: makeQueueId(),
        createdAt: new Date().toISOString(),
        noteId: null,
        baseRevision: null,
        patch: "",
        title: null,
        workflowStage: null,
        localBody: "",
        chainedFromPrevious: false,
        session: sessionCopy,
      };
    }

    const currentNote = this.notes.find((n) => n.id === noteId);
    const acked = this.ackedNotes[noteId];
    if (!currentNote || !acked) {
      return null;
    }

    const hasQueuedForNote = this.queue.some((q) => q.noteId === noteId);
    const baseTip = this.queuedTipNotes[noteId] ?? {
      title: acked.title,
      body: acked.body,
      workflowStage: acked.workflowStage,
    };

    const patch = createPatch(baseTip.body, currentNote.body);
    const title = currentNote.title !== baseTip.title ? currentNote.title : null;
    const workflowStage = currentNote.workflowStage !== baseTip.workflowStage ? currentNote.workflowStage : null;

    this.queuedTipNotes[noteId] = {
      title: currentNote.title,
      body: currentNote.body,
      workflowStage: currentNote.workflowStage,
    };

    return {
      id: makeQueueId(),
      createdAt: new Date().toISOString(),
      noteId,
      baseRevision: acked.revision,
      patch,
      title,
      workflowStage,
      localBody: currentNote.body,
      chainedFromPrevious: hasQueuedForNote,
      session: sessionCopy,
    };
  }

  private async enqueueDirtyOnly(): Promise<void> {
    if (!this.dirty) return;
    const item = this.buildQueuedItemFromDirty();
    this.dirty = false;
    if (item) {
      this.queue = [...this.queue, item];
      await this.opts.localStore.enqueue(this.getStorageScope(), item);
    }
    await this.persistSnapshot();
    this.emit();
  }

  async flush(options: { keepalive?: boolean } = {}): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.conflict) return;

    if (this.isOffline()) {
      await this.enqueueDirtyOnly();
      return;
    }

    // If there are queued items, ensure any current dirty edit is appended first so FIFO order is preserved
    if (this.queue.length > 0 && this.dirty) {
      await this.enqueueDirtyOnly();
    }

    if (this.inFlight) return;

    // Replay queued items sequentially first
    if (this.queue.length > 0) {
      await this.replayQueue(options);
      return;
    }

    if (!this.dirty) return;

    const noteId = this.session.openNoteId;
    const sessionCopy: SessionInput = {
      ...this.session,
      pendingAction: this.session.pendingAction ? { ...this.session.pendingAction } : null,
    };

    let command: SaveCommand;
    let localBody = "";

    if (!noteId) {
      command = {
        noteId: null,
        baseRevision: null,
        patch: "",
        title: null,
        workflowStage: null,
        resolution: null,
        session: sessionCopy,
      };
    } else {
      const currentNote = this.notes.find((n) => n.id === noteId);
      const acked = this.ackedNotes[noteId];
      if (!currentNote || !acked) {
        this.dirty = false;
        this.emit();
        return;
      }
      localBody = currentNote.body;
      command = {
        noteId,
        baseRevision: acked.revision,
        patch: createPatch(acked.body, currentNote.body),
        title: currentNote.title !== acked.title ? currentNote.title : null,
        workflowStage: currentNote.workflowStage !== acked.workflowStage ? currentNote.workflowStage : null,
        resolution: null,
        session: sessionCopy,
      };
    }

    this.dirty = false;
    this.inFlight = true;
    this.errorMessage = null;
    this.emit();

    try {
      const outcome = await this.opts.api.saveSession(command, options);
      this.inFlight = false;

      if (!outcome.ok) {
        this.conflict = {
          noteId: outcome.conflict.noteId,
          localBody,
          details: outcome.conflict,
        };
        this.emit();
        return;
      }

      this.applyServerSaveSuccess(outcome.note, outcome.session.updatedAt);
      await this.persistSnapshot();
      this.emit();

      // If more edits arrived while in flight, flush again
      if (this.dirty && !options.keepalive) {
        this.scheduleDebouncedFlush();
      }
    } catch (error) {
      this.inFlight = false;
      if (error instanceof HttpApiError && error.status === 401) {
        this.opts.onUnauthorized?.();
        return;
      }

      if (error instanceof NetworkUnavailableError) {
        this.browserOnline = false;
      } else {
        this.errorMessage = error instanceof Error ? error.message : "Save failed. Queued for retry.";
      }

      // Queue the failed save so nothing is lost
      const fallbackItem: QueuedSaveItem = {
        id: makeQueueId(),
        createdAt: new Date().toISOString(),
        noteId: command.noteId,
        baseRevision: command.baseRevision,
        patch: command.patch,
        title: command.title,
        workflowStage: command.workflowStage,
        localBody,
        chainedFromPrevious: false,
        session: sessionCopy,
      };
      this.queue = [...this.queue, fallbackItem];
      if (command.noteId) {
        const prev = this.ackedNotes[command.noteId];
        this.queuedTipNotes[command.noteId] = {
          title: command.title ?? prev?.title ?? "",
          body: localBody,
          workflowStage: command.workflowStage ?? prev?.workflowStage ?? "drafting",
        };
      }
      await this.opts.localStore.enqueue(this.getStorageScope(), fallbackItem);
      await this.persistSnapshot();
      this.emit();
    }
  }

  private async replayQueue(options: { keepalive?: boolean } = {}): Promise<void> {
    this.inFlight = true;
    this.errorMessage = null;
    this.emit();

    try {
      while (this.queue.length > 0 && !this.isOffline() && !this.conflict) {
        const item = this.queue[0];
        const acked = item.noteId ? this.ackedNotes[item.noteId] : undefined;
        const baseRevision =
          item.chainedFromPrevious && acked ? acked.revision : item.baseRevision;

        const command: SaveCommand = {
          noteId: item.noteId,
          baseRevision,
          patch: item.patch,
          title: item.title,
          workflowStage: item.workflowStage,
          resolution: null,
          session: item.session,
        };

        const outcome = await this.opts.api.saveSession(command, options);
        if (!outcome.ok) {
          const currentNote = item.noteId ? this.notes.find((n) => n.id === item.noteId) : undefined;
          this.conflict = {
            noteId: outcome.conflict.noteId,
            localBody: currentNote?.body ?? item.localBody,
            details: outcome.conflict,
          };
          this.inFlight = false;
          this.emit();
          return;
        }

        this.applyServerSaveSuccess(outcome.note, outcome.session.updatedAt, item.id);
        this.queue = this.queue.slice(1);
        await this.opts.localStore.shiftQueue(this.getStorageScope(), item.id);
        await this.persistSnapshot();
        this.emit();
      }
    } catch (error) {
      if (error instanceof HttpApiError && error.status === 401) {
        this.inFlight = false;
        this.opts.onUnauthorized?.();
        return;
      }
      if (error instanceof NetworkUnavailableError) {
        this.browserOnline = false;
      } else {
        this.errorMessage = error instanceof Error ? error.message : "Failed to replay pending saves.";
      }
    } finally {
      this.inFlight = false;
      this.emit();
    }
  }

  private applyServerSaveSuccess(
    serverNote: NoteRecord | null,
    savedAt: string,
    processedQueueItemId?: string,
  ): void {
    this.lastSavedAt = savedAt;
    const hasRemainingQueue = this.queue.some((q) => q.id !== processedQueueItemId);
    if (!this.dirty && !hasRemainingQueue) {
      this.clearPendingSession();
    }
    if (!this.manualOffline && this.channel) {
      try {
        this.channel.postMessage({
          type: "server-saved",
          userId: this.opts.user.id,
          senderTabId: this.tabId,
        });
      } catch {
        // ignore channel errors
      }
    }
    if (!serverNote) return;

    this.ackedNotes[serverNote.id] = {
      title: serverNote.title,
      body: serverNote.body,
      workflowStage: serverNote.workflowStage,
      revision: serverNote.revision,
    };

    const hasRemainingQueueForNote = this.queue.some(
      (q) => q.id !== processedQueueItemId && q.noteId === serverNote.id,
    );

    if (!this.dirty && !hasRemainingQueueForNote) {
      this.notes = this.notes.map((n) => (n.id === serverNote.id ? serverNote : n));
      this.queuedTipNotes[serverNote.id] = {
        title: serverNote.title,
        body: serverNote.body,
        workflowStage: serverNote.workflowStage,
      };
    } else {
      this.notes = this.notes.map((n) =>
        n.id === serverNote.id
          ? { ...n, revision: serverNote.revision, updatedAt: serverNote.updatedAt }
          : n,
      );
    }
  }

  async resolveConflict(choice: ConflictChoice): Promise<void> {
    if (!this.conflict) return;
    if (this.isOffline()) {
      this.errorMessage = "Go online to send your conflict choice.";
      this.emit();
      return;
    }

    const { noteId, localBody, details } = this.conflict;
    const currentNote = this.notes.find((n) => n.id === noteId);
    const command: SaveCommand = {
      noteId,
      baseRevision: details.serverRevision,
      patch: "",
      title: currentNote?.title ?? details.serverTitle,
      workflowStage: currentNote?.workflowStage ?? details.serverWorkflowStage,
      resolution: { choice, localBody },
      session: {
        ...this.session,
        openNoteId: noteId,
        pendingAction: this.session.pendingAction ? { ...this.session.pendingAction } : null,
      },
    };

    this.inFlight = true;
    this.errorMessage = null;
    this.emit();

    try {
      const outcome = await this.opts.api.saveSession(command);
      this.inFlight = false;

      if (!outcome.ok) {
        this.conflict = {
          noteId: outcome.conflict.noteId,
          localBody,
          details: outcome.conflict,
        };
        this.emit();
        return;
      }

      this.conflict = null;
      this.dirty = false;
      this.queue = this.queue.filter((item) => item.noteId !== noteId);
      await this.opts.localStore.replaceQueue(this.getStorageScope(), this.queue);

      if (outcome.note) {
        this.notes = this.notes.map((n) => (n.id === outcome.note!.id ? outcome.note! : n));
        this.ackedNotes[outcome.note.id] = {
          title: outcome.note.title,
          body: outcome.note.body,
          workflowStage: outcome.note.workflowStage,
          revision: outcome.note.revision,
        };
        this.queuedTipNotes[outcome.note.id] = {
          title: outcome.note.title,
          body: outcome.note.body,
          workflowStage: outcome.note.workflowStage,
        };
      }
      this.lastSavedAt = outcome.session.updatedAt;
      await this.persistSnapshot();
      this.emit();

      if (this.queue.length > 0) {
        await this.replayQueue();
      }
    } catch (error) {
      this.inFlight = false;
      if (error instanceof HttpApiError && error.status === 401) {
        this.opts.onUnauthorized?.();
        return;
      }
      if (error instanceof NetworkUnavailableError) {
        this.browserOnline = false;
      } else {
        this.errorMessage = error instanceof Error ? error.message : "Failed to apply conflict choice.";
      }
      this.emit();
    }
  }

  private updateSessionAndMarkDirty(updates: Partial<SessionInput>): void {
    this.session = {
      ...this.session,
      ...updates,
      deviceName: this.opts.deviceName,
    };
    this.markDirty();
  }
}
