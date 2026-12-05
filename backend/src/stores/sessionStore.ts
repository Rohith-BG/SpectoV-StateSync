import type { SessionInput, SessionRecord } from "../domain/types.js";

export interface SessionStore {
  findByUser(userId: string): Promise<SessionRecord | null>;
  save(userId: string, input: SessionInput): Promise<SessionRecord>;
}
