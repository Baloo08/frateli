"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import type { KeyboardShortcutsMode } from "@/lib/auth";

const COMMON_TIME_ZONES = [
  "UTC",
  "America/Mexico_City",
  "America/Guatemala",
  "America/Bogota",
  "America/Lima",
  "America/Santiago",
  "America/Argentina/Buenos_Aires",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/Madrid",
];

export function PreferencesClient({
  locale,
  initialPreferredLocale,
  initialShortcutsMode,
  initialTimeZone,
}: {
  locale: Locale;
  initialPreferredLocale: Locale;
  initialShortcutsMode: KeyboardShortcutsMode;
  initialTimeZone: string;
}) {
  const router = useRouter();
  const m = getMessages(locale);

  const [preferredLocale, setPreferredLocale] = useState<Locale>(initialPreferredLocale);
  const [keyboardShortcutsMode, setKeyboardShortcutsMode] =
    useState<KeyboardShortcutsMode>(initialShortcutsMode);
  const [timeZone, setTimeZone] = useState<string>(initialTimeZone || "UTC");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timeZones = COMMON_TIME_ZONES.includes(timeZone)
    ? COMMON_TIME_ZONES
    : [timeZone, ...COMMON_TIME_ZONES];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/account/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredLocale,
          keyboardShortcutsMode,
          timeZone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.error || m.preferences.errorMessage);
        return;
      }
      setStatusMessage(m.preferences.savedMessage);
      router.refresh();
    } catch {
      setErrorMessage(m.preferences.errorMessage);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ maxWidth: "780px", margin: "0 auto", width: "100%" }}>
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{m.preferences.title}</h1>
        <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>{m.preferences.subtitle}</p>

        <div aria-live="polite">
          {statusMessage && <div className="alert alert-success">{statusMessage}</div>}
          {errorMessage && (
            <div className="alert alert-error" role="alert">
              {errorMessage}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <div className="field">
            <label htmlFor="pref-locale">{m.preferences.preferredLanguage}</label>
            <select
              id="pref-locale"
              autoComplete="language"
              value={preferredLocale}
              onChange={(e) => setPreferredLocale(e.target.value as Locale)}
            >
              <option value="es">{m.common.spanish}</option>
              <option value="en">{m.common.english}</option>
            </select>
          </div>

          <fieldset
            style={{
              border: "1px solid var(--border-subtle)",
              borderRadius: "var(--radius)",
              padding: "16px",
              minWidth: 0,
              maxWidth: "100%",
            }}
          >
            <legend style={{ fontWeight: 700, fontSize: "0.9375rem" }}>{m.preferences.keyboardShortcutsLabel}</legend>
            <div className="stack" style={{ gap: "10px", marginTop: "6px" }}>
              <label className="choice-row">
                <input
                  type="radio"
                  name="keyboardShortcutsMode"
                  value="single_key"
                  checked={keyboardShortcutsMode === "single_key"}
                  onChange={() => setKeyboardShortcutsMode("single_key")}
                />
                <span>{m.preferences.shortcutSingleKey}</span>
              </label>

              <label className="choice-row">
                <input
                  type="radio"
                  name="keyboardShortcutsMode"
                  value="modifier_only"
                  checked={keyboardShortcutsMode === "modifier_only"}
                  onChange={() => setKeyboardShortcutsMode("modifier_only")}
                />
                <span>{m.preferences.shortcutModifierOnly}</span>
              </label>

              <label className="choice-row">
                <input
                  type="radio"
                  name="keyboardShortcutsMode"
                  value="disabled"
                  checked={keyboardShortcutsMode === "disabled"}
                  onChange={() => setKeyboardShortcutsMode("disabled")}
                />
                <span>{m.preferences.shortcutDisabled}</span>
              </label>
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="pref-tz">{m.preferences.timeZoneLabel}</label>
            <select
              id="pref-tz"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
            >
              {timeZones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? m.common.loading : m.preferences.savePreferences}
            </button>
          </div>
        </form>
      </section>

      <section className="card stack">
        <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="shortcuts-cap">
          <table>
            <caption id="shortcuts-cap">{m.preferences.shortcutsReferenceTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{m.preferences.shortcutActionCol}</th>
                <th scope="col">{m.preferences.shortcutKeyCol}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{m.preferences.shortcutPlayPause}</td>
                <td>
                  <code>{keyboardShortcutsMode === "modifier_only" ? "Alt + Space" : "Space / K"}</code>
                </td>
              </tr>
              <tr>
                <td>{m.preferences.shortcutMute}</td>
                <td>
                  <code>{keyboardShortcutsMode === "modifier_only" ? "Alt + M" : "M"}</code>
                </td>
              </tr>
              <tr>
                <td>{m.preferences.shortcutCaptions}</td>
                <td>
                  <code>{keyboardShortcutsMode === "modifier_only" ? "Alt + C" : "C"}</code>
                </td>
              </tr>
              <tr>
                <td>{m.preferences.shortcutFullscreen}</td>
                <td>
                  <code>{keyboardShortcutsMode === "modifier_only" ? "Alt + F" : "F"}</code>
                </td>
              </tr>
              <tr>
                <td>{m.preferences.shortcutSplit}</td>
                <td>
                  <code>{keyboardShortcutsMode === "modifier_only" ? "Alt + S" : "S"}</code>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
