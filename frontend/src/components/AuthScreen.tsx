import { useState, type FormEvent } from "react";
import type { AuthApi } from "../ports";
import { HttpApiError, NetworkUnavailableError } from "../services/httpApiClient";
import type { AuthResult } from "../types";
import { AlertIcon, ArrowLeftIcon, EyeIcon, EyeOffIcon } from "./Icons";

const GUEST_EMAIL = "reviewer@statesync.dev";
const GUEST_PASSWORD = "reviewer123";

interface AuthScreenProps {
  authApi: AuthApi;
  onBack?: () => void;
  onAuthenticated: (result: AuthResult) => void;
}

export function AuthScreen({
  authApi,
  onBack,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result =
        mode === "register"
          ? await authApi.register(email, password)
          : await authApi.login(email, password);
      onAuthenticated(result);
    } catch (err) {
      if (err instanceof HttpApiError) {
        setError(err.message);
      } else if (err instanceof NetworkUnavailableError) {
        setError("Cannot reach the server. Check your connection and try again.");
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fillGuestCredentials() {
    setMode("login");
    setEmail(GUEST_EMAIL);
    setPassword(GUEST_PASSWORD);
    setError(null);
  }

  return (
    <div className="auth-shell">
      <main className="auth-card">
        {onBack && (
          <button type="button" className="btn-quiet btn-sm btn-with-icon auth-back-btn" onClick={onBack}>
            <ArrowLeftIcon width={13} height={13} />
            <span>Back to overview</span>
          </button>
        )}

        <header className="auth-header">
          <div className="auth-brand-row">
            <span className="brand-glyph" aria-hidden="true" />
            <h1 className="brand-title">
              {mode === "login" ? "Log in to StateSync" : "Create your account"}
            </h1>
          </div>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Sign in to resume your notepad from the exact line, cursor, stage, and draft you left behind."
              : "Register with an email and password to sync your notepad and session across devices."}
          </p>
        </header>

        <form onSubmit={handleSubmit} className="auth-form">
          <label className="field-label">
            <span>Email</span>
            <input
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="text-input"
            />
          </label>

          <label className="field-label">
            <span>Password</span>
            <div className="password-field">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "At least 6 characters" : "Your password"}
                className="text-input password-input"
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </label>

          {error && (
            <div className="alert-error" role="alert">
              <AlertIcon className="inline-icon" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary auth-submit">
            {submitting
              ? mode === "register"
                ? "Creating account..."
                : "Signing in..."
              : mode === "register"
                ? "Create account"
                : "Log in"}
          </button>
        </form>

        <div className="auth-switch">
          {mode === "login" ? (
            <>
              <span>Don&apos;t have an account?</span>
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
              >
                Register
              </button>
            </>
          ) : (
            <>
              <span>Already have an account?</span>
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
              >
                Log in
              </button>
            </>
          )}
        </div>

        {mode === "login" && (
          <section className="guest-box" aria-label="Guest reviewer credentials">
            <div className="guest-box-header">
              <span className="guest-box-title">Guest reviewer credentials</span>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={fillGuestCredentials}
              >
                Use guest credentials
              </button>
            </div>
            <dl className="guest-creds">
              <div>
                <dt>Email</dt>
                <dd><code>{GUEST_EMAIL}</code></dd>
              </div>
              <div>
                <dt>Password</dt>
                <dd><code>{GUEST_PASSWORD}</code></dd>
              </div>
            </dl>
          </section>
        )}
      </main>
    </div>
  );
}
