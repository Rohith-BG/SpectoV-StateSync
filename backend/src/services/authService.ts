import type { PasswordHasher } from "../auth/passwordHasher.js";
import type { TokenIssuer } from "../auth/tokenIssuer.js";
import { AppError } from "../domain/errors.js";
import type { PublicUser } from "../domain/types.js";
import type { UserStore } from "../stores/userStore.js";

export interface AuthResult {
  token: string;
  user: PublicUser;
}

export interface AuthServiceDeps {
  users: UserStore;
  hasher: PasswordHasher;
  tokens: TokenIssuer;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toLowerCase();
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === 11000;
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  async register(rawEmail: unknown, rawPassword: unknown): Promise<AuthResult> {
    const email = normalizeEmail(rawEmail);
    if (!EMAIL_PATTERN.test(email)) {
      throw new AppError("invalid_email", 400, "Enter a valid email address.");
    }
    if (typeof rawPassword !== "string" || rawPassword.length < 6) {
      throw new AppError("invalid_password", 400, "Password must be at least 6 characters.");
    }

    const existing = await this.deps.users.findByEmail(email);
    if (existing) {
      throw new AppError("duplicate_email", 409, "An account with this email already exists.");
    }

    const passwordHash = await this.deps.hasher.hash(rawPassword);
    try {
      const user = await this.deps.users.create({ email, passwordHash });
      const token = this.deps.tokens.sign(user.id);
      return { token, user: { id: user.id, email: user.email } };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError("duplicate_email", 409, "An account with this email already exists.");
      }
      throw error;
    }
  }

  async login(rawEmail: unknown, rawPassword: unknown): Promise<AuthResult> {
    const email = normalizeEmail(rawEmail);
    if (!EMAIL_PATTERN.test(email)) {
      throw new AppError("invalid_email", 400, "Enter a valid email address.");
    }
    if (typeof rawPassword !== "string" || rawPassword.length === 0) {
      throw new AppError("invalid_password", 400, "Enter your password.");
    }

    const user = await this.deps.users.findByEmail(email);
    if (!user) {
      throw new AppError("unknown_email", 404, "No account found for this email.");
    }

    const valid = await this.deps.hasher.verify(rawPassword, user.passwordHash);
    if (!valid) {
      throw new AppError("wrong_password", 401, "Incorrect password.");
    }

    const token = this.deps.tokens.sign(user.id);
    return { token, user: { id: user.id, email: user.email } };
  }

  async authenticate(token: string): Promise<PublicUser> {
    const { userId } = this.deps.tokens.verify(token);
    const user = await this.deps.users.findById(userId);
    if (!user) {
      throw new AppError("unauthorized", 401, "Sign in again to continue.");
    }
    return { id: user.id, email: user.email };
  }
}
