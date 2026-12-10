"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import { Consent8968Field } from "./LegalDisclaimers";

export interface LoginFormProps {
  locale: Locale;
  auth0Enabled?: boolean;
  returnTo?: string | null;
  authError?:
    | "uninvited"
    | "account_suspended"
    | "invite_pending"
    | "auth_required"
    | "auth0_unconfigured"
    | null;
  auth0Email?: string | null;
}

function getAuthErrorMessage(
  code: NonNullable<LoginFormProps["authError"]>,
  isEs: boolean,
  email?: string | null
): string {
  const emailLabel = email ? ` (${email})` : "";
  switch (code) {
    case "uninvited":
      return isEs
        ? `Tu correo${emailLabel} no está autorizado ni invitado en Frateli LMS. Solicita acceso a un administrador o inicia sesión con otra cuenta.`
        : `Your email${emailLabel} is not authorized or invited in Frateli LMS. Contact an administrator or sign in with another account.`;
    case "account_suspended":
      return isEs
        ? `Tu cuenta${emailLabel} está suspendida y no puede acceder a la plataforma.`
        : `Your account${emailLabel} is suspended and cannot access the platform.`;
    case "invite_pending":
      return isEs
        ? `Tu invitación docente${emailLabel} aún no ha sido activada. Usa el enlace de invitación de 72 horas enviado a tu correo antes de ingresar.`
        : `Your teacher invitation${emailLabel} has not been activated yet. Use the 72-hour invite link sent to your email before signing in.`;
    case "auth_required":
      return isEs
        ? "No se pudo completar la sesión con Auth0. Intenta iniciar sesión nuevamente."
        : "Could not complete the Auth0 session. Please try signing in again.";
    case "auth0_unconfigured":
      return isEs
        ? "El inicio de sesión con Auth0 aún no está configurado en este entorno."
        : "Auth0 sign-in is not configured in this environment yet.";
  }
}

export function LoginForm({
  locale,
  auth0Enabled = false,
  returnTo = null,
  authError = null,
  auth0Email = null,
}: LoginFormProps) {
  const router = useRouter();
  const m = getMessages(locale);
  const isEs = locale === "es";
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [consent8968, setConsent8968] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const postLoginTarget = returnTo
    ? `/api/auth/post-login?returnTo=${encodeURIComponent(returnTo)}`
    : "/api/auth/post-login";
  const auth0LoginHref = `/auth/login?returnTo=${encodeURIComponent(postLoginTarget)}`;
  const displayedAuthError = authError
    ? getAuthErrorMessage(authError, isEs, auth0Email)
    : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (mode === "register") {
      if (fullName.trim().length < 2) {
        setError(m.checkout.invalidName);
        return;
      }
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setError(m.checkout.invalidEmail);
        return;
      }
      if (password.length < 8) {
        setError(m.checkout.invalidPassword);
        return;
      }
      if (!consent8968) {
        setError(m.legal.consentRequiredError);
        return;
      }
    } else {
      if (!trimmedEmail || !password) {
        setError(m.auth.invalidCredentials);
        return;
      }
    }

    setBusy(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email: trimmedEmail, password, returnTo: returnTo || undefined }
          : {
              fullName: fullName.trim(),
              email: trimmedEmail,
              password,
              preferredLocale: locale,
              consent8968: true,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "No se pudo completar la operación." : "Request failed."));
        return;
      }
      router.push(data.redirectTo || "/");
      router.refresh();
    } catch {
      setError(isEs ? "Error de red al conectar con Frateli." : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div className="row" role="tablist" aria-label={isEs ? "Modo de acceso" : "Access mode"}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className={`btn ${mode === "login" ? "btn-primary" : ""}`}
          onClick={() => {
            setMode("login");
            setError(null);
          }}
        >
          {isEs ? "Iniciar sesión" : "Sign in"}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className={`btn ${mode === "register" ? "btn-primary" : ""}`}
          onClick={() => {
            setMode("register");
            setError(null);
          }}
        >
          {isEs ? "Crear cuenta estudiante" : "Student sign up"}
        </button>
      </div>

      <h1>
        {mode === "login"
          ? isEs
            ? "Acceso a Frateli LMS"
            : "Sign in to Frateli LMS"
          : isEs
          ? "Registro de Estudiante"
          : "Student Registration"}
      </h1>

      <div aria-live="polite">
        {(displayedAuthError || error) && (
          <div id="login-form-error" className="alert alert-error stack" role="alert">
            <span>{error || displayedAuthError}</span>
            {auth0Enabled && auth0Email && (
              <div>
                <a href="/auth/logout" className="btn">
                  {isEs ? "Cerrar sesión de Auth0" : "Sign out of Auth0"}
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {auth0Enabled && mode === "login" && (
        <div className="stack" style={{ gap: "10px" }}>
          <a
            href={auth0LoginHref}
            className="btn btn-primary"
            style={{ width: "100%", minHeight: "44px", textAlign: "center" }}
          >
            {isEs ? "Continuar con Auth0 SSO" : "Continue with Auth0 SSO"}
          </a>
          <p
            style={{
              margin: 0,
              textAlign: "center",
              fontSize: "0.875rem",
              color: "var(--text-secondary)",
            }}
          >
            {isEs ? "o ingresa con tus credenciales locales" : "or sign in with local credentials"}
          </p>
        </div>
      )}

      <form noValidate onSubmit={handleSubmit} aria-label={mode === "login" ? "Login" : "Register"}>
        {mode === "register" && (
          <div className="field">
            <label htmlFor="fullName">{isEs ? "Nombre completo" : "Full name"}</label>
            <input
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="email">{isEs ? "Correo electrónico" : "Email address"}</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="password">{isEs ? "Contraseña" : "Password"}</label>
          <div className="row" style={{ alignItems: "stretch" }}>
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={mode === "register" ? 8 : 1}
              required
              style={{ flex: 1 }}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword
                ? isEs
                  ? "Ocultar"
                  : "Hide"
                : isEs
                ? "Mostrar"
                : "Show"}
            </button>
          </div>
          {mode === "register" && (
            <span className="hint">
              {isEs ? "Mínimo 8 caracteres." : "Minimum 8 characters."}
            </span>
          )}
        </div>

        {mode === "register" && (
          <Consent8968Field
            locale={locale}
            checked={consent8968}
            onChange={setConsent8968}
            disabled={busy}
            errorId="login-form-error"
          />
        )}

        <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%" }}>
          {busy
            ? isEs
              ? "Procesando..."
              : "Processing..."
            : mode === "login"
            ? isEs
              ? "Entrar al Campus"
              : "Enter Campus"
            : isEs
            ? "Registrarme"
            : "Create account"}
        </button>
      </form>
    </section>
  );
}
