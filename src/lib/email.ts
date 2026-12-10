import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { query } from "./db";
import { getAppBaseUrl, getEnv } from "./env";
import { getEmailQueue } from "./queues";
import { getCacheRedis, getQueueRedis } from "./redis";
import { logAudit } from "./audit";

export type EmailTemplateKey =
  | "invite_teacher"
  | "account_suspended"
  | "password_reset"
  | "video_studio_enabled"
  | "video_studio_disabled"
  | "video_studio_requested"
  | "course_published"
  | "course_rejected"
  | "quiz_graded"
  | "certificate_issued";

interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url: string, fallback: string): string {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return fallback;
}

function wrapAccessibleHtml(locale: "es" | "en", title: string, bodyHtml: string): string {
  const safeTitle = escapeHtml(title);
  const footerText =
    locale === "es"
      ? "Mensaje automático enviado desde Frateli Campus Virtual."
      : "Automated message sent from Frateli Virtual Campus.";

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background:#F8FAFC;color:#0F172A;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F8FAFC;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;">
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:13px;font-weight:700;letter-spacing:0.06em;color:#1D4ED8;text-transform:uppercase;">Frateli Campus Virtual</p>
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0F172A;">${safeTitle}</h1>
              <div style="color:#334155;font-size:16px;line-height:1.6;">${bodyHtml}</div>
              <hr style="border:none;border-top:1px solid #E2E8F0;margin:28px 0 16px;" />
              <p style="margin:0;font-size:13px;color:#475569;">${footerText}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function ctaButton(href: string, label: string): string {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  return `<p style="margin:20px 0;"><a href="${safeHref}" style="display:inline-block;padding:12px 20px;background:#1D4ED8;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">${safeLabel}</a></p><p style="margin:8px 0 0;font-size:13px;color:#475569;word-break:break-all;">${safeHref}</p>`;
}

export function renderEmailTemplate(
  templateKey: EmailTemplateKey,
  locale: "es" | "en",
  payload: Record<string, string>
): RenderedEmail {
  const appUrl = getAppBaseUrl();
  const isEs = locale === "es";

  switch (templateKey) {
    case "invite_teacher": {
      const link = sanitizeUrl(payload.inviteUrl || payload.activationUrl || "", `${appUrl}/login`);
      const hours = escapeHtml(payload.expiresHours || "72");
      const name = escapeHtml(payload.fullName || "");
      const inviter = payload.invitedByName ? escapeHtml(payload.invitedByName) : "";
      const subject = isEs
        ? "Invitación como docente en Frateli Campus Virtual"
        : "Teacher invitation to Frateli Campus Virtual";
      const body = isEs
        ? `<p>Hola ${name},</p><p>${inviter ? `${inviter} te ha invitado` : "Has sido invitado"} como docente a Frateli Campus Virtual. Activa tu cuenta usando el siguiente enlace (válido por ${hours} horas):</p>${ctaButton(link, "Activar cuenta docente")}`
        : `<p>Hello ${name},</p><p>${inviter ? `${inviter} has invited you` : "You have been invited"} as a teacher on Frateli Campus Virtual. Activate your account using this link (valid for ${hours} hours):</p>${ctaButton(link, "Activate teacher account")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n\n${isEs ? "Activa tu cuenta aquí:" : "Activate your account:"} ${link}`,
      };
    }

    case "account_suspended": {
      const name = escapeHtml(payload.fullName || "");
      const reason = escapeHtml(
        payload.reason || (isEs ? "Revisión administrativa" : "Administrative review")
      );
      const support = escapeHtml(payload.supportEmail || getEnv().SMTP_USER || "soporte@frateli.edu");
      const subject = isEs
        ? "Tu cuenta en Frateli Campus Virtual ha sido suspendida"
        : "Your Frateli Virtual Campus account has been suspended";
      const body = isEs
        ? `<p>Hola ${name},</p><p>Tu acceso a Frateli Campus Virtual ha sido suspendido temporalmente.</p><p><strong>Motivo:</strong> ${reason}</p><p>Si consideras que se trata de un error, escribe a ${support}.</p>`
        : `<p>Hello ${name},</p><p>Your access to Frateli Virtual Campus has been temporarily suspended.</p><p><strong>Reason:</strong> ${reason}</p><p>If you believe this is an error, contact ${support}.</p>`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${isEs ? "Motivo:" : "Reason:"} ${payload.reason || ""}\n${support}`,
      };
    }

    case "password_reset": {
      const name = escapeHtml(payload.fullName || "");
      const link = sanitizeUrl(payload.resetUrl || "", `${appUrl}/login`);
      const mins = escapeHtml(payload.expiresMinutes || "30");
      const subject = isEs
        ? "Restablecer contraseña — Frateli Campus Virtual"
        : "Password reset — Frateli Virtual Campus";
      const body = isEs
        ? `<p>Hola ${name},</p><p>Recibimos una solicitud para restablecer tu contraseña. Este enlace expira en ${mins} minutos:</p>${ctaButton(link, "Restablecer contraseña")}`
        : `<p>Hello ${name},</p><p>We received a request to reset your password. This link expires in ${mins} minutes:</p>${ctaButton(link, "Reset password")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${link}`,
      };
    }

    case "video_studio_enabled": {
      const name = escapeHtml(payload.fullName || "");
      const reason = escapeHtml(payload.reason || (isEs ? "Autorizado" : "Authorized"));
      const studioUrl = sanitizeUrl(payload.studioUrl || "", `${appUrl}/studio`);
      const subject = isEs
        ? "Video Studio habilitado en tu perfil docente"
        : "Video Studio enabled on your teacher profile";
      const body = isEs
        ? `<p>Hola ${name},</p><p>El superadministrador ha habilitado tu acceso al <strong>Portal de Edición de Video (/studio)</strong>.</p><p><strong>Motivo:</strong> ${reason}</p>${ctaButton(studioUrl, "Abrir Video Studio")}`
        : `<p>Hello ${name},</p><p>The superadmin has enabled your access to the <strong>Video Editing Studio (/studio)</strong>.</p><p><strong>Reason:</strong> ${reason}</p>${ctaButton(studioUrl, "Open Video Studio")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${studioUrl}`,
      };
    }

    case "video_studio_disabled": {
      const name = escapeHtml(payload.fullName || "");
      const reason = escapeHtml(
        payload.reason || (isEs ? "Actualización de permisos" : "Permissions updated")
      );
      const teachUrl = sanitizeUrl(payload.teachUrl || "", `${appUrl}/teach`);
      const subject = isEs
        ? "Acceso a Video Studio deshabilitado"
        : "Video Studio access disabled";
      const body = isEs
        ? `<p>Hola ${name},</p><p>Tu acceso a Video Studio ha sido revocado.</p><p><strong>Motivo:</strong> ${reason}</p>${ctaButton(teachUrl, "Ir al Portal Docente")}`
        : `<p>Hello ${name},</p><p>Your Video Studio access has been revoked.</p><p><strong>Reason:</strong> ${reason}</p>${ctaButton(teachUrl, "Go to Teacher Portal")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${teachUrl}`,
      };
    }

    case "video_studio_requested": {
      const teacherName = escapeHtml(payload.teacherName || "");
      const teacherEmail = escapeHtml(payload.teacherEmail || "");
      const justification = escapeHtml(payload.justification || "");
      const reviewUrl = sanitizeUrl(payload.reviewUrl || "", `${appUrl}/admin/studio-access`);
      const subject = isEs
        ? `Nueva solicitud de Video Studio: ${payload.teacherName || teacherEmail}`
        : `New Video Studio access request: ${payload.teacherName || teacherEmail}`;
      const body = isEs
        ? `<p>El docente <strong>${teacherName}</strong> (${teacherEmail}) solicitó acceso a Video Studio.</p><p><strong>Justificación:</strong> ${justification}</p>${ctaButton(reviewUrl, "Revisar solicitud en /admin")}`
        : `<p>Instructor <strong>${teacherName}</strong> (${teacherEmail}) requested Video Studio access.</p><p><strong>Justification:</strong> ${justification}</p>${ctaButton(reviewUrl, "Review request in /admin")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${payload.justification || ""}\n${reviewUrl}`,
      };
    }

    case "course_published": {
      // Preserve admin SMTP test route compatibility when { subject, message } is passed
      if (payload.message && !payload.courseTitle) {
        const subject =
          payload.subject || (isEs ? "Notificación de Frateli LMS" : "Frateli LMS Notification");
        const safeMsg = escapeHtml(payload.message);
        return {
          subject,
          html: wrapAccessibleHtml(locale, subject, `<p>${safeMsg}</p>`),
          text: `${subject}\n${payload.message}`,
        };
      }

      const name = escapeHtml(payload.fullName || "");
      const courseTitle = escapeHtml(payload.courseTitle || "Frateli");
      const courseUrl = sanitizeUrl(payload.courseUrl || "", `${appUrl}/catalog`);
      const subject = isEs
        ? `Curso publicado: ${payload.courseTitle || "Frateli"}`
        : `Course published: ${payload.courseTitle || "Frateli"}`;
      const body = isEs
        ? `<p>Hola ${name},</p><p>El curso <strong>${courseTitle}</strong> ya está publicado y disponible para los estudiantes.</p>${ctaButton(courseUrl, "Ver curso publicado")}`
        : `<p>Hello ${name},</p><p>The course <strong>${courseTitle}</strong> is now published and available to students.</p>${ctaButton(courseUrl, "View published course")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${courseUrl}`,
      };
    }

    case "course_rejected": {
      const name = escapeHtml(payload.fullName || "");
      const courseTitle = escapeHtml(payload.courseTitle || "Frateli");
      const notes = escapeHtml(
        payload.reviewNotes || payload.reason || (isEs ? "Requiere ajustes" : "Needs updates")
      );
      const curriculumUrl = sanitizeUrl(payload.curriculumUrl || "", `${appUrl}/teach`);
      const subject = isEs
        ? `Curso devuelto a borrador: ${payload.courseTitle || "Frateli"}`
        : `Course returned to draft: ${payload.courseTitle || "Frateli"}`;
      const body = isEs
        ? `<p>Hola ${name},</p><p>Tu curso <strong>${courseTitle}</strong> fue devuelto a estado borrador tras la revisión administrativa.</p><p><strong>Observaciones:</strong> ${notes}</p>${ctaButton(curriculumUrl, "Editar currículo del curso")}`
        : `<p>Hello ${name},</p><p>Your course <strong>${courseTitle}</strong> was returned to draft following administrative review.</p><p><strong>Review notes:</strong> ${notes}</p>${ctaButton(curriculumUrl, "Edit course curriculum")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${payload.reviewNotes || payload.reason || ""}\n${curriculumUrl}`,
      };
    }

    case "quiz_graded": {
      if (payload.message && !payload.assessmentTitle && !payload.finalScorePct) {
        const subject =
          payload.subject ||
          (isEs ? "Tu evaluación ha sido calificada" : "Your assessment has been graded");
        const safeMsg = escapeHtml(payload.message);
        return {
          subject,
          html: wrapAccessibleHtml(locale, subject, `<p>${safeMsg}</p>`),
          text: `${subject}\n${payload.message}`,
        };
      }

      const name = escapeHtml(payload.fullName || "");
      const assessmentTitle = escapeHtml(
        payload.assessmentTitle || (isEs ? "Evaluación" : "Assessment")
      );
      const score = escapeHtml(payload.finalScorePct || "0");
      const feedback = payload.feedback ? escapeHtml(payload.feedback) : "";
      const gradesUrl = sanitizeUrl(payload.gradesUrl || "", `${appUrl}/learn/grades`);
      const passedFlag =
        payload.passed === "true"
          ? isEs
            ? "Aprobado"
            : "Passed"
          : payload.passed === "false"
          ? isEs
            ? "No aprobado"
            : "Not passed"
          : "";
      const subject = isEs
        ? `Evaluación calificada: ${payload.assessmentTitle || "Frateli"}`
        : `Assessment graded: ${payload.assessmentTitle || "Frateli"}`;
      const body = isEs
        ? `<p>Hola ${name},</p><p>Tu entrega para <strong>${assessmentTitle}</strong> ha sido calificada.</p><p><strong>Calificación:</strong> ${score}%${passedFlag ? ` (${passedFlag})` : ""}</p>${feedback ? `<p><strong>Retroalimentación:</strong> ${feedback}</p>` : ""}${ctaButton(gradesUrl, "Ver mis calificaciones")}`
        : `<p>Hello ${name},</p><p>Your submission for <strong>${assessmentTitle}</strong> has been graded.</p><p><strong>Score:</strong> ${score}%${passedFlag ? ` (${passedFlag})` : ""}</p>${feedback ? `<p><strong>Feedback:</strong> ${feedback}</p>` : ""}${ctaButton(gradesUrl, "View my grades")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${score}%\n${payload.feedback || ""}\n${gradesUrl}`,
      };
    }

    case "certificate_issued": {
      const name = escapeHtml(payload.fullName || "");
      const courseTitle = escapeHtml(payload.courseTitle || "Frateli");
      const code = escapeHtml(payload.verificationCode || "");
      const verifyUrl = sanitizeUrl(
        payload.verifyUrl || payload.certificateUrl || "",
        `${appUrl}/verify/${payload.verificationCode || ""}`
      );
      const subject = isEs
        ? `Certificado emitido: ${payload.courseTitle || "Frateli"}`
        : `Certificate issued: ${payload.courseTitle || "Frateli"}`;
      const body = isEs
        ? `<p>¡Felicitaciones ${name}!</p><p>Has completado el curso <strong>${courseTitle}</strong>. Código de verificación: <code>${code}</code>.</p>${ctaButton(verifyUrl, "Verificar certificado")}`
        : `<p>Congratulations ${name}!</p><p>You have completed <strong>${courseTitle}</strong>. Verification code: <code>${code}</code>.</p>${ctaButton(verifyUrl, "Verify certificate")}`;
      return {
        subject,
        html: wrapAccessibleHtml(locale, subject, body),
        text: `${subject}\n${verifyUrl}`,
      };
    }
  }
}

export function isSmtpConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.SMTP_USER && env.SMTP_APP_PASSWORD);
}

export async function enqueueEmail(params: {
  recipientUserId?: string | null;
  recipientEmail: string;
  templateKey: EmailTemplateKey;
  locale: "es" | "en";
  payload: Record<string, string>;
}): Promise<string> {
  const rendered = renderEmailTemplate(params.templateKey, params.locale, params.payload);
  const configured = isSmtpConfigured();
  const res = await query<{ id: string }>(
    `INSERT INTO email_outbox (
       recipient_user_id, recipient_email, template_key, locale, subject, payload_json, status, last_error
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      params.recipientUserId ?? null,
      params.recipientEmail,
      params.templateKey,
      params.locale,
      rendered.subject,
      JSON.stringify(params.payload),
      configured ? "pending" : "suppressed",
      configured ? null : "SMTP_USER or SMTP_APP_PASSWORD is not configured",
    ]
  );

  const outboxId = res.rows[0].id;
  if (!configured) {
    return outboxId;
  }

  try {
    await getEmailQueue().add("send-email", { outboxId }, { jobId: outboxId });
    await query(
      `UPDATE email_outbox SET status = 'queued' WHERE id = $1 AND status = 'pending'`,
      [outboxId]
    );
  } catch {
    // Sweeper in worker will pick up pending rows
  }
  return outboxId;
}

async function notifySuperadmins(titleEs: string, titleEn: string) {
  const admins = await query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'superadmin' AND status = 'active'`
  ).catch(() => ({ rows: [] }));
  for (const admin of admins.rows) {
    await query(
      `INSERT INTO notifications (user_id, type, title_es, title_en, link_path)
       VALUES ($1, 'smtp_alert', $2, $3, '/admin/resources')`,
      [admin.id, titleEs, titleEn]
    ).catch(() => undefined);
  }
}

export async function sendOutboxEmailNow(outboxId: string): Promise<{
  ok: boolean;
  messageId?: string;
  error?: string;
  circuitOpen?: boolean;
  deferred?: boolean;
  unconfigured?: boolean;
  permanent?: boolean;
}> {
  const env = getEnv();
  if (!env.SMTP_USER || !env.SMTP_APP_PASSWORD) {
    await query(
      `UPDATE email_outbox
       SET status = 'suppressed',
           last_error = 'SMTP_USER or SMTP_APP_PASSWORD is not configured'
       WHERE id = $1 AND status IN ('pending', 'queued')`,
      [outboxId]
    ).catch(() => undefined);
    return {
      ok: false,
      error: "SMTP_USER or SMTP_APP_PASSWORD is not configured",
      unconfigured: true,
    };
  }

  try {
    const circuitOpen = await getQueueRedis().get("smtp:circuit:open");
    if (circuitOpen === "1") {
      return {
        ok: false,
        error: "SMTP circuit breaker is open (550 5.4.5)",
        circuitOpen: true,
      };
    }
  } catch {
    // Fail-open if Redis unreachable
  }

  const rowRes = await query<{
    id: string;
    recipient_email: string;
    template_key: EmailTemplateKey;
    locale: "es" | "en";
    payload_json: Record<string, string>;
    attempts?: number;
  }>(
    `SELECT id, recipient_email, template_key, locale, payload_json, attempts
     FROM email_outbox WHERE id = $1`,
    [outboxId]
  );

  const row = rowRes.rows[0];
  if (!row) return { ok: false, error: "Outbox row not found" };

  // Daily quota check & 80% warning (never inflate counter past SMTP_DAILY_LIMIT on deferred retries)
  try {
    const cache = getCacheRedis();
    const dayKey = new Date().toISOString().slice(0, 10);
    const dailyKey = `rl:smtp:daily:${dayKey}`;
    const existingRaw =
      typeof (cache as { get?: (k: string) => Promise<string | null> }).get === "function"
        ? await (cache as { get: (k: string) => Promise<string | null> }).get(dailyKey)
        : null;
    const existingCount = Number(existingRaw ?? "0");
    if (Number.isFinite(existingCount) && existingCount >= env.SMTP_DAILY_LIMIT) {
      await query(
        `UPDATE email_outbox
         SET status = 'pending',
             scheduled_at = now() + interval '1 hour',
             last_error = 'Deferred: SMTP_DAILY_LIMIT reached'
         WHERE id = $1`,
        [outboxId]
      ).catch(() => undefined);
      return { ok: false, error: "SMTP_DAILY_LIMIT reached", deferred: true };
    }

    const count = await cache.incr(dailyKey);
    if (count === 1) {
      await cache.expire(dailyKey, 90_000);
    }

    if (count > env.SMTP_DAILY_LIMIT) {
      if (typeof (cache as { decr?: (k: string) => Promise<number> }).decr === "function") {
        await (cache as { decr: (k: string) => Promise<number> }).decr(dailyKey).catch(() => undefined);
      }
      await query(
        `UPDATE email_outbox
         SET status = 'pending',
             scheduled_at = now() + interval '1 hour',
             last_error = 'Deferred: SMTP_DAILY_LIMIT reached'
         WHERE id = $1`,
        [outboxId]
      ).catch(() => undefined);
      return { ok: false, error: "SMTP_DAILY_LIMIT reached", deferred: true };
    }

    const warnThreshold = Math.ceil(env.SMTP_DAILY_LIMIT * 0.8);
    if (count >= warnThreshold) {
      const warnRes = await cache.set(`rl:smtp:warn80:${dayKey}`, "1", "EX", 90_000, "NX");
      if (warnRes === "OK") {
        await logAudit({
          actorId: null,
          actorRole: null,
          portalContext: "system",
          action: "email.daily_quota_warning",
          resourceType: "email_outbox",
          resourceId: outboxId,
          metadata: { count, limit: env.SMTP_DAILY_LIMIT },
        }).catch(() => undefined);
        await notifySuperadmins(
          `Alerta SMTP: ${count}/${env.SMTP_DAILY_LIMIT} correos diarios enviados (>=80%)`,
          `SMTP Alert: ${count}/${env.SMTP_DAILY_LIMIT} daily emails sent (>=80%)`
        );
      }
    }
  } catch {
    // Proceed if cache Redis is unavailable
  }

  const rendered = renderEmailTemplate(row.template_key, row.locale, row.payload_json || {});
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    requireTLS: env.SMTP_PORT === 587,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_APP_PASSWORD,
    },
  });

  try {
    const info = await transporter.sendMail({
      from: env.SMTP_FROM,
      to: row.recipient_email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    await query(
      `UPDATE email_outbox
       SET status = 'sent', smtp_message_id = $2, attempts = attempts + 1, sent_at = now(), last_error = NULL
       WHERE id = $1`,
      [outboxId, info.messageId]
    );
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const responseCode = (err as { responseCode?: number })?.responseCode;
    const isQuota550 =
      responseCode === 550 ||
      /5\.4\.5|Daily user sending limit/i.test(errorMsg);

    if (isQuota550) {
      try {
        await getQueueRedis().set("smtp:circuit:open", "1", "EX", 3600);
      } catch {
        // Ignore Redis error
      }
      await logAudit({
        actorId: null,
        actorRole: null,
        portalContext: "system",
        action: "email.circuit_opened",
        resourceType: "email_outbox",
        resourceId: outboxId,
        metadata: { error: errorMsg.slice(0, 500) },
      }).catch(() => undefined);
      await notifySuperadmins(
        "Circuito SMTP abierto por límite 550 5.4.5 (pausado 1 hora)",
        "SMTP circuit opened due to 550 5.4.5 limit (paused 1 hour)"
      );
      await query(
        `UPDATE email_outbox
         SET status = 'pending',
             attempts = attempts + 1,
             scheduled_at = now() + interval '1 hour',
             last_error = $2
         WHERE id = $1`,
        [outboxId, errorMsg.slice(0, 1000)]
      );
      return { ok: false, error: errorMsg, circuitOpen: true };
    }

    const nextAttempts = Number(row.attempts ?? 0) + 1;
    const isPermanent5xx =
      typeof responseCode === "number" &&
      responseCode >= 500 &&
      responseCode < 600 &&
      responseCode !== 550;
    const isFinalFailure = isPermanent5xx || nextAttempts >= 5;
    const backoffSeconds = Math.min(3600, 30 * Math.pow(2, Math.max(0, nextAttempts - 1)));

    await query(
      `UPDATE email_outbox
       SET status = CASE WHEN $3 THEN 'failed' ELSE 'pending' END,
           attempts = attempts + 1,
           scheduled_at = CASE WHEN $3 THEN scheduled_at ELSE now() + ($4 * interval '1 second') END,
           last_error = $2
       WHERE id = $1`,
      [outboxId, errorMsg.slice(0, 1000), isFinalFailure, backoffSeconds]
    );
    return { ok: false, error: errorMsg, permanent: isFinalFailure };
  }
}

export interface EmailSweepRedisLike {
  set(
    key: string,
    value: string,
    expiryMode: "PX",
    time: number,
    setMode: "NX"
  ): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export async function sweepEmailOutboxOnce(
  connection: EmailSweepRedisLike
): Promise<number> {
  if (!isSmtpConfigured()) {
    return 0;
  }

  const lockToken = crypto.randomUUID();
  const locked = await connection.set("lock:smtp:sweep", lockToken, "PX", 55_000, "NX");
  if (locked !== "OK") return 0;

  const circuitOpen = await connection.get("smtp:circuit:open");
  if (circuitOpen === "1") return 0;

  const due = await query<{ id: string }>(
    `SELECT id FROM email_outbox
     WHERE (
       (status = 'pending' AND scheduled_at <= now())
       OR (status = 'queued' AND created_at < now() - interval '2 minutes')
     )
     ORDER BY created_at ASC
     LIMIT 25`
  );
  let processed = 0;
  for (const row of due.rows) {
    try {
      await getEmailQueue().add(
        "send-email",
        { outboxId: row.id },
        { jobId: `sweep-${row.id}-${Math.floor(Date.now() / 60_000)}` }
      );
      await query(
        `UPDATE email_outbox SET status = 'queued' WHERE id = $1 AND status = 'pending'`,
        [row.id]
      );
      processed += 1;
    } catch {
      await sendOutboxEmailNow(row.id).catch(() => undefined);
    }
  }
  return processed;
}
