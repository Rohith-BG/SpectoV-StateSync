import type { PasswordHasher } from "../auth/passwordHasher.js";
import type { NoteStore } from "../stores/noteStore.js";
import type { SessionStore } from "../stores/sessionStore.js";
import type { UserStore } from "../stores/userStore.js";

export const GUEST_EMAIL = "reviewer@statesync.dev";
export const GUEST_PASSWORD = "reviewer123";

const SAMPLE_BODY = [
  "StateSync stores your working session alongside your notes so signing in on another browser or device opens right where you stopped.",
  "",
  "1. Session continuity",
  "Every edit, cursor move, scroll offset, workflow stage change, and unfinished rename draft is written to IndexedDB immediately and pushed over HTTP via PUT /api/session.",
  "",
  "2. Cross-device resume",
  "Leave your cursor mid-sentence in this paragraph or scroll down further, then open another tab or browser profile and sign in with the same account. The editor focuses where you stopped and restores your exact scroll position.",
  "",
  "3. Offline queue & merge",
  "Use Go offline (Demo) in the top bar to queue edits locally in IndexedDB without sending HTTP requests. When you switch back online, queued patches replay in order against the server.",
  "",
  "4. Conflict handling",
  "Non-overlapping edits on a stale revision merge cleanly via diff-match-patch. Overlapping edits in the same sentences return HTTP 409 and offer Keep mine, Keep theirs, or Keep both.",
  "",
  "5. Sample checklist",
  "- Confirm the 'Continued from where you left off' banner appears on resume.",
  "- Scroll down to test exact pixel scroll restoration across tabs.",
  "- Start a Rename draft without applying to verify pending-action persistence.",
  "- Toggle Go offline (Demo) and verify edits stay isolated until reconnected.",
].join("\n");

export interface SeedDeps {
  users: UserStore;
  notes: NoteStore;
  sessions: SessionStore;
  hasher: PasswordHasher;
}

export async function seedGuestAccount(deps: SeedDeps): Promise<void> {
  const existing = await deps.users.findByEmail(GUEST_EMAIL);
  if (existing) return;

  const passwordHash = await deps.hasher.hash(GUEST_PASSWORD);
  let user;
  try {
    user = await deps.users.create({ email: GUEST_EMAIL, passwordHash });
  } catch {
    // Ignore duplicate key race if another process seeded concurrently
    return;
  }

  const note = await deps.notes.create(user.id, {
    title: "Welcome to StateSync (Reviewer Guide)",
    body: SAMPLE_BODY,
    workflowStage: "reviewing",
  });

  const midSentenceOffset = SAMPLE_BODY.indexOf("Leave your cursor mid-sentence") + 30;
  await deps.sessions.save(user.id, {
    deviceName: "Seeded Session",
    openNoteId: note.id,
    selectionStart: midSentenceOffset,
    selectionEnd: midSentenceOffset,
    scrollTop: 80,
    focusField: "body",
    scratchExpression: "",
    pendingAction: null,
  });
}
