import Link from "next/link";
import type { Locale } from "@/i18n";
import { getDefaultPortalPath, type SessionUser } from "@/lib/auth";
import { AppShell } from "./AppShell";
import { LogoutButton } from "./LogoutButton";
import { TeacherStudioRequestCard } from "./TeacherStudioRequestCard";

export type ForbiddenVariant =
  | "studio_locked"
  | "suspended"
  | "invited"
  | "uninvited"
  | "cross_portal";

export function ForbiddenView({
  variant,
  locale,
  user = null,
  email = null,
  auth0Enabled = false,
  hasPendingStudioRequest = false,
}: {
  variant: ForbiddenVariant;
  locale: Locale;
  user?: SessionUser | null;
  email?: string | null;
  auth0Enabled?: boolean;
  hasPendingStudioRequest?: boolean;
}) {
  const isEs = locale === "es";

  const copy: Record<
    ForbiddenVariant,
    { title: string; body: string }
  > = {
    studio_locked: {
      title: isEs
        ? "Acceso a Video Studio no habilitado (403)"
        : "Video Studio Access Not Enabled (403)",
      body: isEs
        ? "El portal /studio requiere autorización explícita (video_editor_enabled) del superadministrador."
        : "The /studio portal requires explicit superadmin authorization (video_editor_enabled).",
    },
    suspended: {
      title: isEs ? "Cuenta suspendida (403)" : "Account Suspended (403)",
      body: isEs
        ? `Tu cuenta${email ? ` (${email})` : ""} ha sido suspendida por un administrador y no puede acceder al campus.`
        : `Your account${email ? ` (${email})` : ""} has been suspended by an administrator and cannot access the campus.`,
    },
    invited: {
      title: isEs
        ? "Invitación pendiente de activación (403)"
        : "Invitation Pending Activation (403)",
      body: isEs
        ? `Tu cuenta${email ? ` (${email})` : ""} aún está en estado invitado. Actívala usando el enlace enviado a tu correo antes de continuar.`
        : `Your account${email ? ` (${email})` : ""} is still in invited status. Activate it using the invite link sent to your email before continuing.`,
    },
    uninvited: {
      title: isEs
        ? "Cuenta no autorizada (403)"
        : "Unauthorized Account (403)",
      body: isEs
        ? `El correo${email ? ` (${email})` : ""} no está registrado ni invitado en Frateli LMS. Esta plataforma no crea cuentas automáticamente sin invitación o registro válido.`
        : `The email${email ? ` (${email})` : ""} is not registered or invited in Frateli LMS. This platform does not auto-provision accounts without a valid invitation or registration.`,
    },
    cross_portal: {
      title: isEs ? "Acceso denegado (403)" : "Access Denied (403)",
      body: isEs
        ? "No tienes permisos o asignación de curso para acceder a esta sección."
        : "You do not have the required role or course assignment to access this section.",
    },
  };

  const { title, body } = copy[variant];
  const shellUser = user && user.status === "active" ? user : null;

  return (
    <AppShell user={shellUser} locale={locale}>
      <div className="stack" style={{ maxWidth: "720px", margin: "16px auto", width: "100%" }}>
        <section className="card stack">
          <h1 style={{ margin: 0 }}>{title}</h1>
          <div className="alert alert-error" role="alert">
            {body}
          </div>

          <div className="row" style={{ flexWrap: "wrap", gap: "10px" }}>
            {shellUser && (
              <Link
                href={getDefaultPortalPath(shellUser.role)}
                className="btn btn-primary"
              >
                {variant === "studio_locked"
                  ? isEs
                    ? "Volver a Portal Docente"
                    : "Back to Teacher Portal"
                  : isEs
                  ? "Ir a mi portal"
                  : "Go to my portal"}
              </Link>
            )}
            <Link href="/catalog" className="btn">
              {isEs ? "Ir al catálogo" : "Go to catalog"}
            </Link>
            {auth0Enabled &&
              (variant === "suspended" ||
                variant === "invited" ||
                variant === "uninvited") && (
                <a href="/auth/logout" className="btn btn-primary">
                  {isEs ? "Cerrar sesión de Auth0" : "Sign out of Auth0"}
                </a>
              )}
            {shellUser === null && (
              <LogoutButton
                label={isEs ? "Limpiar sesión local" : "Clear local session"}
              />
            )}
          </div>
        </section>

        {variant === "studio_locked" && shellUser?.role === "teacher" && (
          <TeacherStudioRequestCard
            canStudio={false}
            hasPendingRequest={hasPendingStudioRequest}
            locale={locale}
          />
        )}
      </div>
    </AppShell>
  );
}
