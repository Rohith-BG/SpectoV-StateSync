import { Router, type RequestHandler } from "express";
import { AppError } from "../domain/errors.js";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import type { SessionService } from "../services/sessionService.js";
import { parseCreateNoteCommand, parseSaveCommand } from "./validation.js";

function requireUser(req: AuthenticatedRequest) {
  if (!req.user) {
    throw new AppError("unauthorized", 401, "Sign in to access your notes.");
  }
  return req.user;
}

export function createSessionRouter(sessionService: SessionService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/bootstrap", async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = requireUser(req);
      const data = await sessionService.bootstrap(user);
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  });

  router.post("/notes", async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = requireUser(req);
      const input = parseCreateNoteCommand(req.body);
      const note = await sessionService.createNote(user.id, input);
      res.status(201).json({ note });
    } catch (error) {
      next(error);
    }
  });

  router.put("/session", async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = requireUser(req);
      const command = parseSaveCommand(req.body);
      const result = await sessionService.save(user.id, command);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
