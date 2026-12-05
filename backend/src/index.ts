import "dotenv/config";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { BcryptHasher } from "./auth/passwordHasher.js";
import { seedGuestAccount } from "./services/seedGuest.js";
import { MongoNoteStore, MongoSessionStore, MongoUserStore } from "./stores/mongoStores.js";

const PORT = Number(process.env.PORT ?? 4000);
const MONGODB_URI = process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/statesync";
const JWT_SECRET = process.env.JWT_SECRET ?? "statesync-dev-secret";

async function start(): Promise<void> {
  if (!process.env.JWT_SECRET) {
    console.warn("JWT_SECRET is not set; using development fallback secret.");
  }

  await mongoose.connect(MONGODB_URI);
  console.log(`Connected to MongoDB at ${MONGODB_URI}`);

  const userStore = new MongoUserStore();
  const noteStore = new MongoNoteStore();
  const sessionStore = new MongoSessionStore();
  const hasher = new BcryptHasher();

  await seedGuestAccount({
    users: userStore,
    notes: noteStore,
    sessions: sessionStore,
    hasher,
  });

  const app = createApp({
    userStore,
    noteStore,
    sessionStore,
    hasher,
    jwtSecret: JWT_SECRET,
  });
  app.listen(PORT, () => {
    console.log(`StateSync server listening on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
