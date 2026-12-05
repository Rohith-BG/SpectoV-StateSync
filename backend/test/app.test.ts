import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import DiffMatchPatch from "diff-match-patch";
import { createApp } from "../src/app.js";
import { BcryptHasher } from "../src/auth/passwordHasher.js";
import { GUEST_EMAIL, GUEST_PASSWORD, seedGuestAccount } from "../src/services/seedGuest.js";
import { MemoryNoteStore, MemorySessionStore, MemoryUserStore } from "../src/stores/memoryStores.js";

const dmp = new DiffMatchPatch();

function makePatch(fromText: string, toText: string): string {
  return dmp.patch_toText(dmp.patch_make(fromText, toText));
}

async function requestJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await response.json()) as Record<string, unknown>;
  return { status: response.status, data };
}

describe("StateSync server API", () => {
  let server: http.Server;
  let baseUrl = "";

  before(async () => {
    const userStore = new MemoryUserStore();
    const noteStore = new MemoryNoteStore();
    const sessionStore = new MemorySessionStore();
    const hasher = new BcryptHasher(4);
    await seedGuestAccount({ users: userStore, notes: noteStore, sessions: sessionStore, hasher });
    await seedGuestAccount({ users: userStore, notes: noteStore, sessions: sessionStore, hasher });

    const app = createApp({
      userStore,
      noteStore,
      sessionStore,
      hasher,
      jwtSecret: "test-secret",
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (address && typeof address === "object") {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("handles register, duplicate email, unknown email, wrong password, and login", async () => {
    const reg = await requestJson(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "alice@example.com", password: "password123" },
    });
    assert.equal(reg.status, 201);
    assert.ok(typeof reg.data.token === "string");

    const dup = await requestJson(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "Alice@example.com", password: "password123" },
    });
    assert.equal(dup.status, 409);
    assert.equal((dup.data.error as { code: string }).code, "duplicate_email");

    const unknown = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "nobody@example.com", password: "password123" },
    });
    assert.equal(unknown.status, 404);
    assert.equal((unknown.data.error as { code: string }).code, "unknown_email");

    const wrongPw = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "alice@example.com", password: "wrong" },
    });
    assert.equal(wrongPw.status, 401);
    assert.equal((wrongPw.data.error as { code: string }).code, "wrong_password");

    const ok = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "alice@example.com", password: "password123" },
    });
    assert.equal(ok.status, 200);
    assert.ok(typeof ok.data.token === "string");
  });

  it("persists working session across logins and isolates accounts", async () => {
    const alice = await requestJson(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "writer@example.com", password: "password123" },
    });
    const aliceToken = alice.data.token as string;

    const bob = await requestJson(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "other@example.com", password: "password123" },
    });
    const bobToken = bob.data.token as string;

    const created = await requestJson(baseUrl, "/api/notes", {
      method: "POST",
      token: aliceToken,
      body: { title: "Launch Plan", body: "First sentence.", workflowStage: "drafting" },
    });
    assert.equal(created.status, 201);
    const note = created.data.note as { id: string; body: string; revision: number };

    const updatedBody = "First sentence. Second sentence mid-thought";
    const saveRes = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token: aliceToken,
      body: {
        noteId: note.id,
        baseRevision: note.revision,
        patch: makePatch(note.body, updatedBody),
        title: null,
        workflowStage: "reviewing",
        resolution: null,
        session: {
          deviceName: "Device A",
          openNoteId: note.id,
          selectionStart: 20,
          selectionEnd: 20,
          scrollTop: 42,
          focusField: "body",
          scratchExpression: "12 * (4 + ",
          pendingAction: { type: "rename", draftTitle: "Launch Checklist" },
        },
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal((saveRes.data.note as { revision: number }).revision, 2);

    // Device B logs in with same credentials and calls bootstrap
    const aliceDeviceB = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "writer@example.com", password: "password123" },
    });
    const boot = await requestJson(baseUrl, "/api/bootstrap", {
      token: aliceDeviceB.data.token as string,
    });
    assert.equal(boot.status, 200);
    const bootNotes = boot.data.notes as Array<{ id: string; body: string; workflowStage: string }>;
    const bootSession = boot.data.session as {
      openNoteId: string;
      selectionStart: number;
      scrollTop: number;
      focusField: string;
      scratchExpression: string;
      pendingAction: { type: string; draftTitle: string };
    };
    assert.equal(bootNotes.length, 1);
    assert.equal(bootNotes[0].body, updatedBody);
    assert.equal(bootNotes[0].workflowStage, "reviewing");
    assert.equal(bootSession.openNoteId, note.id);
    assert.equal(bootSession.selectionStart, 20);
    assert.equal(bootSession.scrollTop, 42);
    assert.equal(bootSession.focusField, "body");
    assert.equal(bootSession.scratchExpression, "12 * (4 + ");
    assert.deepEqual(bootSession.pendingAction, { type: "rename", draftTitle: "Launch Checklist" });

    // Bob cannot touch Alice's note
    const forbidden = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token: bobToken,
      body: {
        noteId: note.id,
        baseRevision: 2,
        patch: "",
        title: "Hacked",
        workflowStage: null,
        resolution: null,
        session: {
          deviceName: "Bob",
          openNoteId: note.id,
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
        },
      },
    });
    assert.equal(forbidden.status, 404);
  });

  it("merges clean non-overlapping stale patches and returns 409 + resolves conflicts on overlapping edits", async () => {
    const auth = await requestJson(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "merge@example.com", password: "password123" },
    });
    const token = auth.data.token as string;

    const initialBody =
      "Paragraph one has original words here.\n\nParagraph two is separated cleanly.\n\nParagraph three sits at the end.";
    const created = await requestJson(baseUrl, "/api/notes", {
      method: "POST",
      token,
      body: { title: "Merge Test", body: initialBody, workflowStage: "drafting" },
    });
    const note = created.data.note as { id: string; revision: number };

    // Device B edits paragraph 3 (revision 1 -> 2)
    const deviceBBody =
      "Paragraph one has original words here.\n\nParagraph two is separated cleanly.\n\nParagraph three edited on B.";
    const saveB = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token,
      body: {
        noteId: note.id,
        baseRevision: 1,
        patch: makePatch(initialBody, deviceBBody),
        title: null,
        workflowStage: null,
        resolution: null,
        session: {
          deviceName: "Device B",
          openNoteId: note.id,
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
        },
      },
    });
    assert.equal(saveB.status, 200);

    // Device A (stale baseRevision 1) edits paragraph 1 -> clean merge!
    const deviceABodyClean =
      "Paragraph one edited cleanly on A.\n\nParagraph two is separated cleanly.\n\nParagraph three sits at the end.";
    const saveAClean = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token,
      body: {
        noteId: note.id,
        baseRevision: 1,
        patch: makePatch(initialBody, deviceABodyClean),
        title: null,
        workflowStage: null,
        resolution: null,
        session: {
          deviceName: "Device A",
          openNoteId: note.id,
          selectionStart: 5,
          selectionEnd: 5,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
        },
      },
    });
    assert.equal(saveAClean.status, 200);
    const mergedNote = saveAClean.data.note as { body: string; revision: number };
    assert.equal(mergedNote.revision, 3);
    assert.match(mergedNote.body, /Paragraph one edited cleanly on A/);
    assert.match(mergedNote.body, /Paragraph three edited on B/);

    // Now Device B (still at revision 2) edits the same paragraph 1 -> overlapping conflict!
    const deviceBConflictDraft =
      "Paragraph one overwritten differently on B.\n\nParagraph two is separated cleanly.\n\nParagraph three edited on B.";
    const conflictRes = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token,
      body: {
        noteId: note.id,
        baseRevision: 2,
        patch: makePatch(deviceBBody, deviceBConflictDraft),
        title: null,
        workflowStage: null,
        resolution: null,
        session: {
          deviceName: "Device B",
          openNoteId: note.id,
          selectionStart: 10,
          selectionEnd: 10,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
        },
      },
    });
    assert.equal(conflictRes.status, 409);
    const conflict = (conflictRes.data.error as { conflict: { serverRevision: number; serverBody: string } }).conflict;
    assert.equal(conflict.serverRevision, 3);
    assert.equal(conflict.serverBody, mergedNote.body);

    // Resolve with keep-both
    const resolved = await requestJson(baseUrl, "/api/session", {
      method: "PUT",
      token,
      body: {
        noteId: note.id,
        baseRevision: conflict.serverRevision,
        patch: "",
        title: null,
        workflowStage: null,
        resolution: { choice: "keep-both", localBody: deviceBConflictDraft },
        session: {
          deviceName: "Device B",
          openNoteId: note.id,
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          focusField: "body",
          scratchExpression: "",
          pendingAction: null,
        },
      },
    });
    assert.equal(resolved.status, 200);
    const resolvedNote = resolved.data.note as { body: string; revision: number };
    assert.equal(resolvedNote.revision, 4);
    assert.equal(resolvedNote.body, `${deviceBConflictDraft}\n\n${mergedNote.body}`);
  });

  it("allows reviewer guest credentials to log in and bootstrap seeded session", async () => {
    const loginRes = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: GUEST_EMAIL, password: GUEST_PASSWORD },
    });
    assert.equal(loginRes.status, 200);
    const bootRes = await requestJson(baseUrl, "/api/bootstrap", {
      token: loginRes.data.token as string,
    });
    assert.equal(bootRes.status, 200);
    const notes = bootRes.data.notes as Array<{ title: string }>;
    const session = bootRes.data.session as { scrollTop: number; selectionStart: number };
    assert.equal(notes.length, 1);
    assert.ok(session.selectionStart > 0);
    assert.equal(session.scrollTop, 80);
  });
});
