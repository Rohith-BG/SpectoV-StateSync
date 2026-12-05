import jwt from "jsonwebtoken";
import { AppError } from "../domain/errors.js";

export interface TokenIssuer {
  sign(userId: string): string;
  verify(token: string): { userId: string };
}

export class JwtIssuer implements TokenIssuer {
  constructor(private readonly secret: string) {}

  sign(userId: string): string {
    return jwt.sign({ sub: userId }, this.secret, { expiresIn: "30d" });
  }

  verify(token: string): { userId: string } {
    try {
      const payload = jwt.verify(token, this.secret);
      if (typeof payload === "string" || typeof payload.sub !== "string") {
        throw new AppError("unauthorized", 401, "Sign in again to continue.");
      }
      return { userId: payload.sub };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("unauthorized", 401, "Sign in again to continue.");
    }
  }
}
