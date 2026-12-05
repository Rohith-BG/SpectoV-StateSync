import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { AuthStorage, LocalStore } from "../ports";
import type { LocalWorkspaceSnapshot, PublicUser, QueuedSaveItem } from "../types";

const TOKEN_KEY = "statesync.token";
const USER_KEY = "statesync.user";
const DEVICE_KEY = "statesync.deviceName";

function detectBrowserName(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent;
  if (ua.includes("Edg/")) return "Edge";
  if (ua.includes("Firefox/")) return "Firefox";
  if (ua.includes("Chrome/")) return "Chrome";
  if (ua.includes("Safari/")) return "Safari";
  return "Browser";
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export class LocalAuthStorage implements AuthStorage {
  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  getUser(): PublicUser | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as PublicUser;
      if (parsed && typeof parsed.id === "string" && typeof parsed.email === "string") {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  setAuth(token: string, user: PublicUser): void {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  clearAuth(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  getDeviceName(): string {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const generated = `${detectBrowserName()} · ${randomSuffix()}`;
    localStorage.setItem(DEVICE_KEY, generated);
    return generated;
  }
}

interface StateSyncSchema extends DBSchema {
  snapshots: {
    key: string;
    value: LocalWorkspaceSnapshot;
  };
  queues: {
    key: string;
    value: { userId: string; items: QueuedSaveItem[] };
  };
}

export class IndexedDbLocalStore implements LocalStore {
  private dbPromise: Promise<IDBPDatabase<StateSyncSchema>> | null = null;

  private getDb(): Promise<IDBPDatabase<StateSyncSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<StateSyncSchema>("statesync-notepad", 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains("snapshots")) {
            db.createObjectStore("snapshots", { keyPath: "userId" });
          }
          if (!db.objectStoreNames.contains("queues")) {
            db.createObjectStore("queues", { keyPath: "userId" });
          }
        },
      });
    }
    return this.dbPromise;
  }

  async loadSnapshot(userId: string): Promise<LocalWorkspaceSnapshot | null> {
    const db = await this.getDb();
    return (await db.get("snapshots", userId)) ?? null;
  }

  async saveSnapshot(snapshot: LocalWorkspaceSnapshot): Promise<void> {
    const db = await this.getDb();
    await db.put("snapshots", snapshot);
  }

  async getQueue(userId: string): Promise<QueuedSaveItem[]> {
    const db = await this.getDb();
    const record = await db.get("queues", userId);
    return record?.items ?? [];
  }

  async enqueue(userId: string, item: QueuedSaveItem): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction("queues", "readwrite");
    const existing = await tx.store.get(userId);
    const items = existing?.items ? [...existing.items, item] : [item];
    await tx.store.put({ userId, items });
    await tx.done;
  }

  async shiftQueue(userId: string, id: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction("queues", "readwrite");
    const existing = await tx.store.get(userId);
    if (existing) {
      const next = existing.items.filter((item) => item.id !== id);
      await tx.store.put({ userId, items: next });
    }
    await tx.done;
  }

  async replaceQueue(userId: string, items: QueuedSaveItem[]): Promise<void> {
    const db = await this.getDb();
    await db.put("queues", { userId, items });
  }

  async clearUser(userId: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(["snapshots", "queues"], "readwrite");
    const prefix = `${userId}::`;
    for (const storeName of ["snapshots", "queues"] as const) {
      const store = tx.objectStore(storeName);
      const keys = await store.getAllKeys();
      for (const key of keys) {
        if (key === userId || key.startsWith(prefix)) {
          await store.delete(key);
        }
      }
    }
    await tx.done;
  }
}
