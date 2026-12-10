"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import { Consent8968Field } from "./LegalDisclaimers";

export function InviteAcceptForm({ token, locale }: { token: string; locale: Locale }) {
  const router = useRouter();
  const m = getMessages(locale);
  const isEs = locale === "es";
  const [password, setPassword] = useState("");
  const [consent8968, setConsent8968] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError(m.checkout.invalidPassword);
      return;
    }

    if (!consent8968) {
      setError(m.legal.consentRequiredError);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, consent8968: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "Invitación inválida." : "Invalid invitation."));
        return;
      }
      router.push(data.redirectTo || "/teach");
      router.refresh();
    } catch {
      setError(isEs ? "Error de red al activar la cuenta." : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <h1>{isEs ? "Activar cuenta docente" : "Activate Teacher Account"}</h1>
      <div aria-live="polite">
        {error && (
          <div id="invite-form-error" className="alert alert-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <form noValidate onSubmit={submit}>
        <div className="field">
          <label htmlFor="new-pw">{isEs ? "Nueva contraseña" : "New password"}</label>
          <input
            id="new-pw"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            disabled={busy}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="hint">{isEs ? "Mínimo 8 caracteres." : "Minimum 8 characters."}</span>
        </div>

        <Consent8968Field
          locale={locale}
          checked={consent8968}
          onChange={setConsent8968}
          disabled={busy}
          errorId="invite-form-error"
        />

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? (isEs ? "Activando..." : "Activating...") : isEs ? "Activar y entrar" : "Activate & Sign In"}
        </button>
      </form>
    </section>
  );
}
