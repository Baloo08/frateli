"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import { Consent8968Field } from "./LegalDisclaimers";

export interface CheckoutCourseItem {
  id: string;
  slug: string;
  titleEs: string;
  titleEn: string;
  descriptionEs: string;
  descriptionEn: string;
  passingGradePct: string;
  alreadyEnrolled: boolean;
}

export interface CheckoutFormProps {
  locale: Locale;
  courses: CheckoutCourseItem[];
  initialSelectedCourseIds: string[];
  currentUser: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export function CheckoutForm({
  locale,
  courses,
  initialSelectedCourseIds,
  currentUser,
}: CheckoutFormProps) {
  const router = useRouter();
  const m = getMessages(locale);
  const isEs = locale === "es";

  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedCourseIds);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [consent8968, setConsent8968] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailExistsError, setEmailExistsError] = useState(false);
  const [busy, setBusy] = useState(false);

  function toggleCourse(courseId: string) {
    setSelectedIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEmailExistsError(false);

    if (selectedIds.length === 0) {
      setError(m.checkout.noCourseSelected);
      return;
    }

    if (!currentUser) {
      if (fullName.trim().length < 2) {
        setError(m.checkout.invalidName);
        return;
      }
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setError(m.checkout.invalidEmail);
        return;
      }
      if (password.length < 8) {
        setError(m.checkout.invalidPassword);
        return;
      }
    }

    if (!consent8968) {
      setError(m.legal.consentRequiredError);
      return;
    }

    setBusy(true);
    try {
      const payload = currentUser
        ? {
            courseIds: selectedIds,
            consent8968: true,
          }
        : {
            courseIds: selectedIds,
            consent8968: true,
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            preferredLocale: locale,
          };

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "No se pudo completar la inscripción." : "Enrollment failed."));
        if (res.status === 409 || data.code === "email_exists") {
          setEmailExistsError(true);
        }
        return;
      }

      router.push(data.redirectTo || `/learn/courses/${selectedIds[0]}`);
      router.refresh();
    } catch {
      setError(isEs ? "Error de red al conectar con Frateli." : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div aria-live="polite">
        {error && (
          <div id="checkout-form-error" className="alert alert-error stack" role="alert">
            <span>{error}</span>
            {emailExistsError && (
              <div>
                <Link href="/login?returnTo=/checkout" className="btn">
                  {m.checkout.emailExistsAction}
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      <form noValidate onSubmit={handleSubmit} className="stack">
        <fieldset style={{ border: "none", padding: 0, margin: 0 }} className="stack">
          <legend style={{ fontWeight: 700, fontSize: "1.0625rem", marginBottom: "8px" }}>
            {m.checkout.selectCourses}
          </legend>

          {courses.length === 0 ? (
            <div className="alert">
              {isEs
                ? "No hay cursos publicados disponibles en este momento."
                : "No published courses are currently available."}
            </div>
          ) : (
            <div className="stack" style={{ gap: "10px" }}>
              {courses.map((course) => {
                const title = isEs
                  ? course.titleEs || course.titleEn
                  : course.titleEn || course.titleEs;
                const desc = isEs
                  ? course.descriptionEs || course.descriptionEn
                  : course.descriptionEn || course.descriptionEs;
                const checked = selectedIds.includes(course.id);

                return (
                  <label
                    key={course.id}
                    htmlFor={`checkout-course-${course.id}`}
                    className="choice-row"
                    style={{ alignItems: "flex-start" }}
                  >
                    <input
                      id={`checkout-course-${course.id}`}
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() => toggleCourse(course.id)}
                    />
                    <span className="stack" style={{ gap: "4px", flex: 1 }}>
                      <span className="row" style={{ gap: "8px" }}>
                        <strong>{title}</strong>
                        <span className="badge badge-success">{course.passingGradePct}%</span>
                        {course.alreadyEnrolled && (
                          <span className="badge">
                            {isEs ? "Ya inscrito" : "Already enrolled"}
                          </span>
                        )}
                      </span>
                      <span className="muted" style={{ fontSize: "0.9375rem" }}>
                        {desc}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {currentUser ? (
          <div className="alert">
            {m.checkout.existingUserNote}{" "}
            <strong>
              {currentUser.fullName} ({currentUser.email})
            </strong>
            .
          </div>
        ) : (
          <div className="stack" style={{ gap: "0px" }}>
            <div className="field">
              <label htmlFor="checkout-fullName">
                {isEs ? "Nombre completo" : "Full name"}
              </label>
              <input
                id="checkout-fullName"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                disabled={busy}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="checkout-email">
                {isEs ? "Correo electrónico" : "Email address"}
              </label>
              <input
                id="checkout-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                disabled={busy}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="checkout-password">
                {isEs ? "Contraseña" : "Password"}
              </label>
              <div className="row" style={{ alignItems: "stretch" }}>
                <input
                  id="checkout-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={busy}
                  style={{ flex: 1 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="btn"
                  aria-pressed={showPassword}
                  disabled={busy}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? m.auth.hidePassword : m.auth.showPassword}
                </button>
              </div>
              <span className="hint">
                {isEs ? "Mínimo 8 caracteres." : "Minimum 8 characters."}
              </span>
            </div>
          </div>
        )}

        <Consent8968Field
          locale={locale}
          checked={consent8968}
          onChange={setConsent8968}
          disabled={busy}
          errorId="checkout-form-error"
        />

        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || courses.length === 0}
          style={{ width: "100%" }}
        >
          {busy
            ? m.checkout.processing
            : currentUser
            ? m.checkout.submitExisting
            : m.checkout.submitNew}
        </button>
      </form>
    </section>
  );
}
