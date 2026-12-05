import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { BcryptHasher, type PasswordHasher } from "./auth/passwordHasher.js";
import { JwtIssuer, type TokenIssuer } from "./auth/tokenIssuer.js";
import { AppError } from "./domain/errors.js";
import { DiffMatchPatchMerger, type PatchMerger } from "./domain/patchMerger.js";
import { createAuthMiddleware } from "./middleware/authMiddleware.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createSessionRouter } from "./routes/sessionRoutes.js";
import { AuthService } from "./services/authService.js";
import { ConflictError, SessionService } from "./services/sessionService.js";
import { MongoNoteStore, MongoSessionStore, MongoUserStore } from "./stores/mongoStores.js";
import type { NoteStore } from "./stores/noteStore.js";
import type { SessionStore } from "./stores/sessionStore.js";
import type { UserStore } from "./stores/userStore.js";

export interface AppDependencies {
  userStore?: UserStore;
  noteStore?: NoteStore;
  sessionStore?: SessionStore;
  hasher?: PasswordHasher;
  tokenIssuer?: TokenIssuer;
  merger?: PatchMerger;
  jwtSecret?: string;
}

export function createApp(deps: AppDependencies = {}): Express {
  const userStore = deps.userStore ?? new MongoUserStore();
  const noteStore = deps.noteStore ?? new MongoNoteStore();
  const sessionStore = deps.sessionStore ?? new MongoSessionStore();
  const hasher = deps.hasher ?? new BcryptHasher();
  const tokenIssuer = deps.tokenIssuer ?? new JwtIssuer(deps.jwtSecret ?? process.env.JWT_SECRET ?? "statesync-dev-secret");
  const merger = deps.merger ?? new DiffMatchPatchMerger();

  const authService = new AuthService({ users: userStore, hasher, tokens: tokenIssuer });
  const sessionService = new SessionService({ notes: noteStore, sessions: sessionStore, merger });
  const authenticate = createAuthMiddleware(authService);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use("/api/auth", createAuthRouter(authService));
  app.use("/api", createSessionRouter(sessionService, authenticate));

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateDistDirs = [
    path.resolve(currentDir, "../../frontend/dist"),
    path.resolve(process.cwd(), "frontend/dist"),
    path.resolve(process.cwd(), "../frontend/dist"),
  ];
  const frontendDistDir = candidateDistDirs.find((dir) => fs.existsSync(path.join(dir, "index.html")));
  if (frontendDistDir) {
    const frontendIndexHtml = path.join(frontendDistDir, "index.html");
    app.use(express.static(frontendDistDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(frontendIndexHtml);
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ConflictError) {
      res.status(409).json({
        error: {
          code: error.code,
          message: error.message,
          conflict: error.conflict,
        },
      });
      return;
    }

    if (error instanceof AppError) {
      res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
      return;
    }

    if (error instanceof SyntaxError && "status" in error) {
      res.status(400).json({
        error: {
          code: "invalid_json",
          message: "Request body is not valid JSON.",
        },
      });
      return;
    }

    console.error("Unhandled server error:", error);
    res.status(500).json({
      error: {
        code: "internal_error",
        message: "Something went wrong on the server.",
      },
    });
  });

  return app;
}
