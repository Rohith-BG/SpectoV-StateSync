import type { NextFunction, Request, Response } from "express";
import { AppError } from "../domain/errors.js";
import type { PublicUser } from "../domain/types.js";
import type { AuthService } from "../services/authService.js";

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

export function createAuthMiddleware(authService: AuthService) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.header("authorization");
      if (!header || !header.startsWith("Bearer ")) {
        throw new AppError("unauthorized", 401, "Sign in to access your notes.");
      }
      const token = header.slice("Bearer ".length).trim();
      if (!token) {
        throw new AppError("unauthorized", 401, "Sign in to access your notes.");
      }
      req.user = await authService.authenticate(token);
      next();
    } catch (error) {
      next(error);
    }
  };
}
