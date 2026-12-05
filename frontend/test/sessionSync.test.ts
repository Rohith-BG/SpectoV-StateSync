import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateScratch } from "../src/domain/scratchEvaluator.ts";
import type { LocalStore, WorkspaceApi } from "../src/ports.ts";
import { NetworkUnavailableError } from "../src/services/httpApiClient.ts";
import { SessionSync } from "../src/services/sessionSync.ts";
import type {
  BootstrapResult,
  CreateNoteCommand,
  LocalWorkspaceSnapshot,
  NoteRecord,
  QueuedSaveItem,
  SaveCommand,
  SaveOutcome,
} from "../src/types.ts";

class FakeLocalStore implements LocalStore {
  snapshots = new Map<string, LocalWorkspaceSnapshot>();
  queues = new Map<string, QueuedSaveItem[]>();

  async loadSnapshot(userId: string) {
    return this.snapshots.get(userId) ?? null;
  }
  async saveSnapshot(snapshot: LocalWorkspaceSnapshot) {
    this.snapshots.set(snapshot.userId, structuredClone(snapshot));
  }
  async getQueue(userId: string) {
    return structuredClone(this.queues.get(userId) ?? []);
  }
  async enqueue(userId: string, item: QueuedSaveItem) {
    const existing = this.queues.get(userId) ?? [];
    this.queues.set(userId, [...existing, structuredClone(item)]);
  }
  async shiftQueue(userId: string, id: string) {
    const existing = this.queues.get(userId) ?? [];
    this.queues.set(
      userId,
      existing.filter((item) => item.id !== id),
    );
  }
  async replaceQueue(userId: string, items: QueuedSaveItem[]) {
    this.queues.set(userId, structuredClone(items));
  }
  async clearUser(userId: string) {
    const prefix = `${userId}::`;
    for (const key of [...this.snapshots.keys()]) {
      if (key === userId || key.startsWith(prefix)) this.snapshots.delete(key);
    }
    for (const key of [...this.queues.keys()]) {
      if (key === userId || key.startsWith(prefix)) this.queues.delete(key);
    }
  }
}

class FakeWorkspaceApi implements WorkspaceApi {
  calls: SaveCommand[] = [];
  bootstrapData: BootstrapResult;
  nextSaveHandler: ((cmd: SaveCommand) => SaveOutcome | Promise<SaveOutcome>) | null = null;
  failNetwork = false;

  constructor(bootstrapData: BootstrapResult) {
    this.bootstrapData = bootstrapData;
  }

  async bootstrap(): Promise<BootstrapResult> {
    if (this.failNetwork) throw new NetworkUnavailableError();
    return structuredClone(this.bootstrapData);
  }

  async createNote(input: CreateNoteCommand): Promise<NoteRecord> {
    if (this.failNetwork) throw new NetworkUnavailableError();
    const note: NoteRecord = {
      id: "note-new",
      userId: this.bootstrapData.user.id,
      title: input.title,
      body: input.body,
      workflowStage: input.workflowStage,
      revision: 1,
      updatedAt: new Date().toISOString(),
    };
    this.bootstrapData.notes.unshift(note);
    return note;
  }

  async saveSession(command: SaveCommand): Promise<SaveOutcome> {
    if (this.failNetwork) throw new NetworkUnavailableError();
    this.calls.push(structuredClone(command));
    if (this.nextSaveHandler) {
      return this.nextSaveHandler(command);
    }
    const existing = this.bootstrapData.notes.find((n) => n.id === command.noteId) ?? null;
    const updatedNote = existing
      ? {
          ...existing,
          title: command.title ?? existing.title,
          workflowStage: command.workflowStage ?? existing.workflowStage,
          revision: existing.revision + 1,
          updatedAt: new Date().toISOString(),
        }
      : null;
    return {
      ok: true,
      note: updatedNote,
      session: {
        userId: this.bootstrapData.user.id,
        ...command.session,
        updatedAt: new Date().toISOString(),
      },
    };
  }
}

describe("scratchEvaluator", () => {
  it("evaluates arithmetic safely and detects incomplete or invalid expressions", () => {
    assert.deepEqual(evaluateScratch("12 * (4 + 1)"), { status: "ok", value: 60, formatted: "60" });
    assert.deepEqual(evaluateScratch("-5 + 2.5 * 2"), { status: "ok", value: 0, formatted: "0" });
    assert.equal(evaluateScratch("12 * (4 + ").status, "incomplete");
    assert.equal(evaluateScratch("process.exit(1)").status, "invalid");
    assert.equal(evaluateScratch("   ").status, "empty");
  });
});

describe("SessionSync", () => {
  it("coalesces rapid edits via debounce, queues offline edits, and replays sequentially on reconnect", async () => {
    const note: NoteRecord = {
      id: "n1",
      userId: "u1",
      title: "Draft",
      body: "Hello",
      workflowStage: "drafting",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const api = new FakeWorkspaceApi({
      user: { id: "u1", email: "a@b.com" },
      notes: [note],
      session: null,
    });
    const localStore = new FakeLocalStore();

    const sync = new SessionSync({
      user: { id: "u1", email: "a@b.com" },
      deviceName: "Device A",
      api,
      localStore,
      debounceMs: 25,
      intervalMs: 60000,
    });

    await sync.initialize();

    // Go offline and make two separate edit batches
    await sync.setManualOffline(true);
    sync.updateNoteDraft("n1", { body: "Hello world" }, { selectionStart: 11, selectionEnd: 11 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(api.calls.length, 0);
    assert.equal(sync.getState().pendingCount, 1);

    sync.updateNoteDraft("n1", { body: "Hello world!" }, { selectionStart: 12, selectionEnd: 12 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(api.calls.length, 0);
    assert.equal(sync.getState().pendingCount, 2);

    // Reconnect: queue replays in order and chains baseRevision from ack 1 -> 2 -> 3
    let rev = 1;
    api.nextSaveHandler = (cmd) => {
      rev += 1;
      const updated: NoteRecord = {
        ...note,
        body: rev === 2 ? "Hello world" : "Hello world!",
        revision: rev,
        updatedAt: new Date().toISOString(),
      };
      api.bootstrapData.notes = [updated];
      return {
        ok: true,
        note: updated,
        session: {
          userId: "u1",
          ...cmd.session,
          updatedAt: new Date().toISOString(),
        },
      };
    };

    await sync.setManualOffline(false);
    assert.equal(api.calls.length, 2);
    assert.equal(api.calls[0].baseRevision, 1);
    assert.equal(api.calls[1].baseRevision, 2);
    assert.equal(sync.getState().pendingCount, 0);
    assert.equal(sync.getState().status, "saved");

    sync.dispose();
  });

  it("keeps manual Go offline edits isolated from another tab sharing IndexedDB", async () => {
    const note: NoteRecord = {
      id: "n1",
      userId: "u1",
      title: "Shared Note",
      body: "Server baseline",
      workflowStage: "drafting",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const api = new FakeWorkspaceApi({
      user: { id: "u1", email: "a@b.com" },
      notes: [note],
      session: null,
    });
    const sharedStore = new FakeLocalStore();

    const tabA = new SessionSync({
      user: { id: "u1", email: "a@b.com" },
      deviceName: "Tab A",
      api,
      localStore: sharedStore,
      debounceMs: 20,
      intervalMs: 60000,
    });
    await tabA.initialize();

    await tabA.setManualOffline(true);
    tabA.updateNoteDraft("n1", { body: "Offline draft on Tab A" });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(api.calls.length, 0);
    assert.equal(tabA.getState().pendingCount, 1);

    // Another tab in the same browser shares IndexedDB, but must only see the server state
    const tabB = new SessionSync({
      user: { id: "u1", email: "a@b.com" },
      deviceName: "Tab B",
      api,
      localStore: sharedStore,
      debounceMs: 20,
      intervalMs: 60000,
    });
    await tabB.initialize();
    assert.equal(api.calls.length, 0);
    assert.equal(tabB.getState().notes[0].body, "Server baseline");
    assert.equal(tabB.getState().pendingCount, 0);

    tabA.dispose();
    tabB.dispose();
  });

  it("preserves cursor and scroll across a reload even before debounce fires", async () => {
    const storeMap = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      sessionStorage: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => storeMap.set(k, v),
        removeItem: (k: string) => storeMap.delete(k),
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const note: NoteRecord = {
        id: "n1",
        userId: "u1",
        title: "Long Note",
        body: "A".repeat(2000),
        workflowStage: "drafting",
        revision: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
      };

      const api = new FakeWorkspaceApi({
        user: { id: "u1", email: "a@b.com" },
        notes: [note],
        session: {
          userId: "u1",
          deviceName: "Tab A",
          openNoteId: "n1",
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });
      const localStore = new FakeLocalStore();

      const firstLoad = new SessionSync({
        user: { id: "u1", email: "a@b.com" },
        deviceName: "Tab A",
        api,
        localStore,
        debounceMs: 5000,
        intervalMs: 60000,
      });
      await firstLoad.initialize();

      // Move cursor and scroll, then simulate immediate reload before 400ms debounce fires
      firstLoad.updateSession({
        selectionStart: 1250,
        selectionEnd: 1250,
        scrollTop: 480,
        focusField: "body",
      });
      firstLoad.dispose();

      const afterReload = new SessionSync({
        user: { id: "u1", email: "a@b.com" },
        deviceName: "Tab A",
        api,
        localStore,
        debounceMs: 25,
        intervalMs: 60000,
      });
      await afterReload.initialize();

      assert.equal(afterReload.getState().session.selectionStart, 1250);
      assert.equal(afterReload.getState().session.scrollTop, 480);

      afterReload.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("updates an idle already-open tab when viewed/focused after another tab saved", async () => {
    const listeners = new Map<string, Array<() => void>>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      addEventListener: (event: string, fn: () => void) => {
        const list = listeners.get(event) ?? [];
        list.push(fn);
        listeners.set(event, list);
      },
      removeEventListener: (event: string, fn: () => void) => {
        const list = listeners.get(event) ?? [];
        listeners.set(
          event,
          list.filter((cb) => cb !== fn),
        );
      },
    };

    try {
      const api = new FakeWorkspaceApi({
        user: { id: "u1", email: "a@b.com" },
        notes: [
          {
            id: "n1",
            userId: "u1",
            title: "Note",
            body: "Initial",
            workflowStage: "drafting",
            revision: 1,
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        session: {
          userId: "u1",
          deviceName: "Tab 1",
          openNoteId: "n1",
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });
      const localStore = new FakeLocalStore();

      const tab2 = new SessionSync({
        user: { id: "u1", email: "a@b.com" },
        deviceName: "Tab 2",
        api,
        localStore,
        debounceMs: 25,
        intervalMs: 60000,
      });
      await tab2.initialize();
      const initialRestore = tab2.getState().restoreVersion;

      // Simulate Tab 1 saving new text and scrolling to 100px on the server
      api.bootstrapData.notes[0] = {
        ...api.bootstrapData.notes[0],
        body: "Updated from Tab 1",
        revision: 2,
        updatedAt: "2026-01-01T00:01:00.000Z",
      };
      api.bootstrapData.session = {
        ...api.bootstrapData.session!,
        scrollTop: 100,
        selectionStart: 12,
        selectionEnd: 12,
        updatedAt: "2026-01-01T00:01:00.000Z",
      };

      for (const fn of listeners.get("focus") ?? []) fn();
      await new Promise((r) => setTimeout(r, 120));

      assert.equal(tab2.getState().notes[0].body, "Updated from Tab 1");
      assert.equal(tab2.getState().session.scrollTop, 100);
      assert.equal(tab2.getState().session.selectionStart, 12);
      assert.ok(tab2.getState().restoreVersion > initialRestore);

      tab2.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
