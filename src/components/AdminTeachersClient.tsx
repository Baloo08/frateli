"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  formatDateTime,
  formatNumber,
  getMessages,
  translateStatus,
  type Locale,
} from "@/i18n/format";

interface TeacherRow {
  id: string;
  email: string;
  full_name: string;
  status: string;
  preferred_locale: "es" | "en";
  video_editor_enabled: boolean;
  storage_quota_bytes: string;
  invite_expires_at: string | null;
  specialty_es: string | null;
  specialty_en?: string | null;
  can_publish_courses: boolean;
  used_bytes: string;
}

type PendingTeacherAction =
  | { kind: "status"; teacher: TeacherRow; nextStatus: "active" | "suspended" }
  | { kind: "revoke_invite"; teacher: TeacherRow }
  | { kind: "publish_cap"; teacher: TeacherRow; nextCanPublish: boolean }
  | { kind: "quota"; teacher: TeacherRow };

export function AdminTeachersClient({
  initialTeachers,
  initialSuperadmins = [],
  locale,
  timeZone = "UTC",
}: {
  initialTeachers: TeacherRow[];
  initialSuperadmins?: Array<{ id: string; email: string; full_name: string; status: string }>;
  locale: Locale;
  timeZone?: string;
}) {
  const router = useRouter();
  const isEs = locale === "es";
  const m = getMessages(locale);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [specialtyEs, setSpecialtyEs] = useState("");
  const [preferredLocale, setPreferredLocale] = useState<"es" | "en">("es");
  const [message, setMessage] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const actionDialogRef = useRef<HTMLDialogElement | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingTeacherAction | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [quotaGbInput, setQuotaGbInput] = useState("10");

  const [saEmail, setSaEmail] = useState("");
  const [saFullName, setSaFullName] = useState("");
  const [saPassword, setSaPassword] = useState("");
  const [saMessage, setSaMessage] = useState<string | null>(null);
  const [saError, setSaError] = useState<string | null>(null);

  async function handleAddSuperadmin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSaMessage(null);
    setSaError(null);
    try {
      const res = await fetch("/api/admin/superadmins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: saEmail.trim(),
          fullName: saFullName.trim() || undefined,
          password: saPassword || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaError(data.error ?? "Failed to save superadmin");
      } else {
        setSaMessage(
          isEs
            ? `Cuenta superadmin ${data.action === "created" ? "creada" : "promovida"}: ${data.email}`
            : `Superadmin account ${data.action}: ${data.email}`
        );
        setSaEmail("");
        setSaFullName("");
        setSaPassword("");
        router.refresh();
      }
    } catch {
      setSaError(isEs ? "Error de red." : "Network error.");
    } finally {
      setBusy(false);
    }
  }
  const [dialogError, setDialogError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    setInviteLink(null);
    try {
      const res = await fetch("/api/admin/teachers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          preferredLocale,
          specialtyEs: specialtyEs || undefined,
          tempPassword: tempPassword || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "Error al crear docente." : "Error creating teacher."));
        return;
      }
      setFullName("");
      setEmail("");
      setTempPassword("");
      setSpecialtyEs("");
      setInviteLink(data.inviteUrl || null);
      setMessage(
        isEs
          ? "Docente creado correctamente (y correo encolado si SMTP está activo)."
          : "Teacher created (and invite email queued if SMTP is configured)."
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function openActionDialog(action: PendingTeacherAction) {
    setPendingAction(action);
    setActionReason("");
    setDialogError(null);
    if (action.kind === "quota") {
      const gb = Number(action.teacher.storage_quota_bytes) / 1073741824;
      setQuotaGbInput(Number.isFinite(gb) && gb >= 0 ? gb.toFixed(1) : "10");
    }
    actionDialogRef.current?.showModal();
  }

  async function submitActionDialog(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingAction) return;

    const minLen = pendingAction.kind === "publish_cap" ? 10 : 5;
    if (actionReason.trim().length < minLen) {
      setDialogError(
        isEs
          ? `Ingresa un motivo de auditoría de al menos ${minLen} caracteres.`
          : `Enter an audit reason of at least ${minLen} characters.`
      );
      return;
    }

    setBusy(true);
    setDialogError(null);
    setError(null);
    setMessage(null);

    try {
      let body: Record<string, unknown>;
      if (pendingAction.kind === "status") {
        body = {
          teacherId: pendingAction.teacher.id,
          status: pendingAction.nextStatus,
          reason: actionReason.trim(),
        };
      } else if (pendingAction.kind === "revoke_invite") {
        body = {
          teacherId: pendingAction.teacher.id,
          action: "revoke_invite",
          reason: actionReason.trim(),
        };
      } else if (pendingAction.kind === "publish_cap") {
        body = {
          teacherId: pendingAction.teacher.id,
          canPublishCourses: pendingAction.nextCanPublish,
          reason: actionReason.trim(),
        };
      } else {
        const bytes = Math.max(0, Math.round(Number(quotaGbInput) * 1073741824));
        body = {
          teacherId: pendingAction.teacher.id,
          storageQuotaBytes: bytes,
          reason: actionReason.trim(),
        };
      }

      const res = await fetch("/api/admin/teachers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || !data) {
        setDialogError(
          data?.error ||
            (isEs ? "Error al actualizar docente." : "Teacher update failed.")
        );
        return;
      }
      setDialogError(null);
      actionDialogRef.current?.close();
      setPendingAction(null);
      setMessage(isEs ? "Cambio aplicado y auditado." : "Change applied and audited.");
      router.refresh();
    } catch {
      setDialogError(
        isEs
          ? "Error de conexión al actualizar docente. Intenta de nuevo."
          : "Network error while updating teacher. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  async function resendInvite(teacherId: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    setInviteLink(null);
    try {
      const res = await fetch("/api/admin/teachers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teacherId, action: "resend_invite" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "No se pudo reenviar invitación." : "Resend invite failed."));
        return;
      }
      setInviteLink(data.inviteUrl || null);
      setMessage(
        isEs
          ? "Nueva invitación generada por 72 horas."
          : "New 72-hour invite generated."
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="stack" style={{ gap: "6px" }}>
          <h1 style={{ margin: 0 }}>{isEs ? "Gestión de Docentes" : "Teacher Management"}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {isEs
              ? "Invita docentes, gestiona permisos de publicación y ajusta cuotas de almacenamiento."
              : "Invite instructors, manage publishing permissions, and configure storage quotas."}
          </p>
        </div>
        <div aria-live="polite">
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {message && (
            <div className="alert alert-success">
              {message}
              {inviteLink && (
                <p style={{ marginTop: "8px", marginBottom: 0, overflowWrap: "anywhere" }}>
                  <strong>{isEs ? "Enlace directo de invitación:" : "Direct invite URL:"}</strong>{" "}
                  <code>{inviteLink}</code>
                </p>
              )}
            </div>
          )}
        </div>

        <form onSubmit={handleCreate} className="grid-2">
          <div className="field">
            <label htmlFor="t-name">{isEs ? "Nombre completo" : "Full name"}</label>
            <input id="t-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="t-email">{isEs ? "Correo" : "Email"}</label>
            <input id="t-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="t-spec">{isEs ? "Especialidad" : "Specialty"}</label>
            <input id="t-spec" value={specialtyEs} onChange={(e) => setSpecialtyEs(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="t-loc">{isEs ? "Idioma preferido" : "Preferred language"}</label>
            <select id="t-loc" value={preferredLocale} onChange={(e) => setPreferredLocale(e.target.value as "es" | "en")}>
              <option value="es">{m.common.spanish}</option>
              <option value="en">{m.common.english}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-pw">{isEs ? "Contraseña inicial (opcional)" : "Initial password (optional)"}</label>
            <input
              id="t-pw"
              type="password"
              minLength={8}
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
            />
            <span className="hint">
              {isEs
                ? "Si la dejas vacía, se genera enlace de invitación por correo."
                : "If left blank, an email invite token link is generated."}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "14px", flexWrap: "wrap" }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? (isEs ? "Creando..." : "Creating...") : isEs ? "Crear usuario docente" : "Create teacher user"}
            </button>
          </div>
        </form>
      </section>

      <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="teachers-cap">
        <table>
          <caption id="teachers-cap">{isEs ? "Listado de docentes" : "Teachers directory"}</caption>
          <thead>
            <tr>
              <th scope="col">{isEs ? "Docente" : "Teacher"}</th>
              <th scope="col">{isEs ? "Estado" : "Status"}</th>
              <th scope="col">{isEs ? "Capacidades" : "Capabilities"}</th>
              <th scope="col">{isEs ? "Almacenamiento" : "Storage Quota"}</th>
              <th scope="col">{isEs ? "Acciones" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {initialTeachers.map((t) => {
              const usedMb = Number(t.used_bytes) / (1024 * 1024);
              const quotaGb = Number(t.storage_quota_bytes) / 1073741824;

              return (
                <tr key={t.id}>
                  <td>
                    <strong>{t.full_name}</strong>
                    <div className="hint">{t.email}</div>
                    {t.status === "invited" && t.invite_expires_at && (
                      <div className="hint">
                        {isEs ? "Expira:" : "Expires:"}{" "}
                        {formatDateTime(t.invite_expires_at, locale, timeZone)}
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        t.status === "active"
                          ? "badge-success"
                          : t.status === "suspended"
                          ? "badge-danger"
                          : "badge-warning"
                      }`}
                    >
                      {translateStatus(t.status, locale)}
                    </span>
                  </td>
                  <td>
                    <div className="stack" style={{ gap: "6px" }}>
                      <span className={`badge ${t.video_editor_enabled ? "badge-success" : ""}`}>
                        Studio:{" "}
                        {t.video_editor_enabled
                          ? isEs
                            ? "Habilitado"
                            : "Enabled"
                          : isEs
                          ? "Deshabilitado"
                          : "Disabled"}
                      </span>
                      <span className={`badge ${t.can_publish_courses ? "badge-success" : "badge-warning"}`}>
                        {isEs ? "Publicar cursos:" : "Publish courses:"}{" "}
                        {t.can_publish_courses ? (isEs ? "Sí" : "Yes") : isEs ? "No" : "No"}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="stack" style={{ gap: "6px" }}>
                      <span>
                        {formatNumber(Number(usedMb.toFixed(1)), locale)} MB /{" "}
                        {quotaGb > 0
                          ? `${formatNumber(Number(quotaGb.toFixed(1)), locale)} GB`
                          : isEs
                          ? "Ilimitado"
                          : "Unlimited"}
                      </span>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => openActionDialog({ kind: "quota", teacher: t })}
                      >
                        {isEs ? "Ajustar cuota" : "Edit quota"}
                      </button>
                    </div>
                  </td>
                  <td>
                    <div className="row">
                      {t.status === "active" ? (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            openActionDialog({ kind: "status", teacher: t, nextStatus: "suspended" })
                          }
                        >
                          {isEs ? "Suspender" : "Suspend"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() =>
                            openActionDialog({ kind: "status", teacher: t, nextStatus: "active" })
                          }
                        >
                          {isEs ? "Activar" : "Activate"}
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          openActionDialog({
                            kind: "publish_cap",
                            teacher: t,
                            nextCanPublish: !t.can_publish_courses,
                          })
                        }
                      >
                        {t.can_publish_courses
                          ? isEs
                            ? "Quitar publicación"
                            : "Disable publishing"
                          : isEs
                          ? "Permitir publicar"
                          : "Allow publishing"}
                      </button>

                      {t.status === "invited" && (
                        <>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => void resendInvite(t.id)}
                          >
                            {isEs ? "Reenviar invitación" : "Resend invite"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={busy}
                            onClick={() =>
                              openActionDialog({ kind: "revoke_invite", teacher: t })
                            }
                          >
                            {isEs ? "Revocar invitación" : "Revoke invite"}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Accessible Audit / Quota Modal */}
      <dialog ref={actionDialogRef} aria-labelledby="teacher-action-title" onClose={() => setDialogError(null)}>
        <form onSubmit={submitActionDialog} className="stack">
          <h2 id="teacher-action-title" style={{ margin: 0 }}>
            {pendingAction?.kind === "quota"
              ? isEs
                ? "Actualizar cuota de almacenamiento"
                : "Update Storage Quota"
              : pendingAction?.kind === "publish_cap"
              ? isEs
                ? "Cambiar permiso de publicación"
                : "Toggle Course Publishing Capability"
              : pendingAction?.kind === "revoke_invite"
              ? isEs
                ? "Revocar invitación docente"
                : "Revoke Teacher Invite"
              : pendingAction?.kind === "status" && pendingAction.nextStatus === "suspended"
              ? isEs
                ? "Suspender cuenta docente"
                : "Suspend Teacher Account"
              : isEs
              ? "Activar cuenta docente"
              : "Activate Teacher Account"}
          </h2>

          {pendingAction && (
            <p className="hint" style={{ margin: 0 }}>
              {pendingAction.teacher.full_name} ({pendingAction.teacher.email})
            </p>
          )}

          {dialogError && (
            <div className="alert alert-error" role="alert">
              {dialogError}
            </div>
          )}

          {pendingAction?.kind === "quota" && (
            <div className="field">
              <label htmlFor="quota-gb-input">
                {isEs ? "Cuota en GB (0 = ilimitado)" : "Quota in GB (0 = unlimited)"}
              </label>
              <input
                id="quota-gb-input"
                type="number"
                step="0.5"
                min={0}
                required
                value={quotaGbInput}
                onChange={(e) => setQuotaGbInput(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="teacher-audit-reason">
              {m.a11y.auditReasonLabel} (
              {pendingAction?.kind === "publish_cap"
                ? isEs
                  ? "mín. 10 caracteres"
                  : "min 10 chars"
                : isEs
                ? "mín. 5 caracteres"
                : "min 5 chars"}
              )
            </label>
            <textarea
              id="teacher-audit-reason"
              required
              minLength={pendingAction?.kind === "publish_cap" ? 10 : 5}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
            />
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              onClick={() => actionDialogRef.current?.close()}
            >
              {m.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {m.common.save}
            </button>
          </div>
        </form>
      </dialog>

      <section className="card stack" aria-labelledby="superadmin-heading">
        <div>
          <h2 id="superadmin-heading" style={{ marginBottom: "4px" }}>
            {isEs ? "Acceso Superadministrador" : "Superadmin Access"}
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.9375rem" }}>
            {isEs
              ? "Crea un nuevo superadministrador o promueve un correo existente (por ejemplo, tu correo de Auth0)."
              : "Create a new superadmin or promote an existing email (for example, your Auth0 email)."}
          </p>
        </div>

        {initialSuperadmins.length > 0 && (
          <div className="row" style={{ gap: "8px" }}>
            {initialSuperadmins.map((sa) => (
              <span key={sa.id} className="badge" title={sa.email}>
                {sa.full_name} · {sa.email}
              </span>
            ))}
          </div>
        )}

        <form onSubmit={handleAddSuperadmin} className="grid-3">
          <div className="field">
            <label htmlFor="sa-email">{isEs ? "Correo electrónico" : "Email"}</label>
            <input
              id="sa-email"
              type="email"
              required
              placeholder="tu-correo@frateli.edu"
              value={saEmail}
              onChange={(e) => setSaEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sa-name">{isEs ? "Nombre completo" : "Full name"}</label>
            <input
              id="sa-name"
              placeholder="Superadmin Frateli"
              value={saFullName}
              onChange={(e) => setSaFullName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sa-password">
              {isEs ? "Contraseña (mín. 10, opcional si ya existe)" : "Password (min 10, optional if existing)"}
            </label>
            <input
              id="sa-password"
              type="password"
              minLength={10}
              value={saPassword}
              onChange={(e) => setSaPassword(e.target.value)}
            />
          </div>
          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {isEs ? "Guardar superadministrador" : "Save superadmin"}
            </button>
          </div>
        </form>

        {saMessage && (
          <div role="status" className="alert alert-success">
            {saMessage}
          </div>
        )}
        {saError && (
          <div role="alert" className="alert alert-error">
            {saError}
          </div>
        )}
      </section>
    </div>
  );
}
