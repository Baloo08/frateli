import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { hashPassword, randomToken, sha256Hex } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { enqueueEmail } from "@/lib/email";
import { getAppBaseUrl } from "@/lib/env";
import { invalidateUserRbacCache, revokeAllUserSessionCaches } from "@/lib/redis";

const createTeacherSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().email(),
  preferredLocale: z.enum(["es", "en"]).default("es"),
  specialtyEs: z.string().optional(),
  specialtyEn: z.string().optional(),
  canPublishCourses: z.boolean().default(true),
  tempPassword: z.string().min(8).optional(),
});

const patchTeacherSchema = z.union([
  z.object({
    teacherId: z.string().uuid(),
    action: z.literal("resend_invite"),
  }),
  z.object({
    teacherId: z.string().uuid(),
    action: z.literal("revoke_invite"),
    reason: z.string().trim().min(5).default("Invite revoked by superadmin"),
  }),
  z.object({
    teacherId: z.string().uuid(),
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().min(5),
  }),
  z.object({
    teacherId: z.string().uuid(),
    canPublishCourses: z.boolean(),
    reason: z.string().trim().min(10),
  }),
  z.object({
    teacherId: z.string().uuid(),
    storageQuotaBytes: z.coerce.number().int().min(0),
    reason: z.string().trim().min(5).default("Storage quota updated"),
  }),
]);

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const res = await query(
    `SELECT u.id, u.email, u.full_name, u.status, u.preferred_locale,
            u.video_editor_enabled, u.storage_quota_bytes::text, u.invite_expires_at,
            u.created_at, u.last_login_at,
            tp.specialty_es, tp.specialty_en, tp.can_publish_courses,
            COALESCE((SELECT SUM(va.total_size_bytes) FROM video_assets va WHERE va.owner_id = u.id), 0)::text AS used_bytes
     FROM users u
     LEFT JOIN teacher_profiles tp ON tp.user_id = u.id
     WHERE u.role = 'teacher'
     ORDER BY u.created_at DESC`
  );

  return NextResponse.json({ teachers: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = createTeacherSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid teacher payload" }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const exists = await query(`SELECT 1 FROM users WHERE email = $1`, [email]);
  if (exists.rowCount && exists.rowCount > 0) {
    return NextResponse.json({ error: "Email already exists" }, { status: 409 });
  }

  const rawInviteToken = randomToken(24);
  const inviteTokenHash = sha256Hex(rawInviteToken);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const initialSecret = parsed.data.tempPassword || randomToken(16);
  const passwordHash = await hashPassword(initialSecret);
  const initialStatus = parsed.data.tempPassword ? "active" : "invited";

  const teacherId = await withTransaction(async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO users (
         email, password_hash, full_name, role, status, preferred_locale,
         video_editor_enabled, invite_token_hash, invite_expires_at, created_by
       ) VALUES ($1, $2, $3, 'teacher', $4, $5, false, $6, $7, $8)
       RETURNING id`,
      [
        email,
        passwordHash,
        parsed.data.fullName,
        initialStatus,
        parsed.data.preferredLocale,
        parsed.data.tempPassword ? null : inviteTokenHash,
        parsed.data.tempPassword ? null : expiresAt,
        admin.id,
      ]
    );
    const id = inserted.rows[0].id;

    await client.query(
      `INSERT INTO teacher_profiles (user_id, specialty_es, specialty_en, can_publish_courses)
       VALUES ($1, $2, $3, $4)`,
      [
        id,
        parsed.data.specialtyEs || "Docencia General",
        parsed.data.specialtyEn || "General Instruction",
        parsed.data.canPublishCourses,
      ]
    );

    return id;
  });

  const inviteUrl = `${getAppBaseUrl()}/invite/${rawInviteToken}`;

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "user.teacher_created",
    resourceType: "user",
    resourceId: teacherId,
    afterState: { email, status: initialStatus, preferredLocale: parsed.data.preferredLocale },
  });

  await enqueueEmail({
    recipientUserId: teacherId,
    recipientEmail: email,
    templateKey: "invite_teacher",
    locale: parsed.data.preferredLocale,
    payload: { fullName: parsed.data.fullName, inviteUrl, invitedByName: admin.fullName },
  }).catch(() => undefined);

  return NextResponse.json(
    { ok: true, teacherId, inviteUrl: parsed.data.tempPassword ? null : inviteUrl },
    { status: 201 }
  );
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = patchTeacherSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const d = parsed.data;

  if ("action" in d && d.action === "resend_invite") {
    const teacherRes = await query<{
      id: string;
      email: string;
      full_name: string;
      status: string;
      preferred_locale: "es" | "en";
    }>(
      `SELECT id, email, full_name, status, preferred_locale
       FROM users
       WHERE id = $1 AND role = 'teacher'
       LIMIT 1`,
      [d.teacherId]
    );
    const teacher = teacherRes.rows[0];
    if (!teacher) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }
    if (teacher.status !== "invited") {
      return NextResponse.json(
        { error: "Can only resend invites for users with status invited" },
        { status: 400 }
      );
    }

    const rawInviteToken = randomToken(24);
    const inviteTokenHash = sha256Hex(rawInviteToken);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    await query(
      `UPDATE users SET invite_token_hash = $2, invite_expires_at = $3 WHERE id = $1`,
      [teacher.id, inviteTokenHash, expiresAt]
    );

    const inviteUrl = `${getAppBaseUrl()}/invite/${rawInviteToken}`;

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "user.invite_resent",
      resourceType: "user",
      resourceId: teacher.id,
      afterState: { expiresAt: expiresAt.toISOString() },
    });

    await enqueueEmail({
      recipientUserId: teacher.id,
      recipientEmail: teacher.email,
      templateKey: "invite_teacher",
      locale: teacher.preferred_locale,
      payload: {
        fullName: teacher.full_name,
        inviteUrl,
        invitedByName: admin.fullName,
      },
    }).catch(() => undefined);

    return NextResponse.json({ ok: true, inviteUrl });
  }

  if ("action" in d && d.action === "revoke_invite") {
    const revoked = await query<{ id: string }>(
      `UPDATE users
       SET status = 'suspended',
           invite_token_hash = NULL,
           invite_expires_at = NULL
       WHERE id = $1 AND role = 'teacher'
       RETURNING id`,
      [d.teacherId]
    );
    if (!revoked.rowCount) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }

    await query(
      `UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [d.teacherId]
    );
    await revokeAllUserSessionCaches(d.teacherId);
    await invalidateUserRbacCache(d.teacherId);

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "user.invite_revoked",
      resourceType: "user",
      resourceId: d.teacherId,
      reason: d.reason,
      afterState: { status: "suspended" },
    });

    return NextResponse.json({ ok: true });
  }

  if ("canPublishCourses" in d) {
    const updated = await withTransaction(async (client) => {
      const tRes = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE id = $1 AND role = 'teacher' LIMIT 1`,
        [d.teacherId]
      );
      if (!tRes.rowCount) return false;

      await client.query(
        `INSERT INTO teacher_profiles (user_id, can_publish_courses)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET can_publish_courses = EXCLUDED.can_publish_courses`,
        [d.teacherId, d.canPublishCourses]
      );

      await client.query(
        `INSERT INTO capability_grants (target_user_id, capability, granted, actor_user_id, reason)
         VALUES ($1, 'can_publish_courses', $2, $3, $4)`,
        [d.teacherId, d.canPublishCourses, admin.id, d.reason]
      );
      return true;
    });

    if (!updated) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }

    await invalidateUserRbacCache(d.teacherId);

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "capability.publish_courses_toggled",
      resourceType: "user",
      resourceId: d.teacherId,
      reason: d.reason,
      afterState: { canPublishCourses: d.canPublishCourses },
    });

    return NextResponse.json({ ok: true });
  }

  if ("storageQuotaBytes" in d) {
    const updated = await query<{ id: string }>(
      `UPDATE users SET storage_quota_bytes = $2 WHERE id = $1 AND role = 'teacher' RETURNING id`,
      [d.teacherId, d.storageQuotaBytes]
    );
    if (!updated.rowCount) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }

    await invalidateUserRbacCache(d.teacherId);

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "storage.quota_updated",
      resourceType: "user",
      resourceId: d.teacherId,
      reason: d.reason,
      afterState: { storageQuotaBytes: d.storageQuotaBytes },
    });

    return NextResponse.json({ ok: true });
  }

  // Default status toggle (active | suspended)
  const updated = await query<{
    id: string;
    email?: string;
    full_name?: string;
    preferred_locale?: "es" | "en";
  }>(
    `UPDATE users SET status = $2 WHERE id = $1 AND role = 'teacher' RETURNING id, email, full_name, preferred_locale`,
    [d.teacherId, d.status]
  );
  if (!updated.rowCount) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }

  const row = updated.rows[0];
  if (d.status === "suspended") {
    await query(
      `UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [d.teacherId]
    );
    await revokeAllUserSessionCaches(d.teacherId);

    if (row?.email) {
      await enqueueEmail({
        recipientUserId: d.teacherId,
        recipientEmail: row.email,
        templateKey: "account_suspended",
        locale: row.preferred_locale === "en" ? "en" : "es",
        payload: {
          fullName: row.full_name || row.email,
          reason: d.reason,
        },
      }).catch(() => undefined);
    }
  }
  await invalidateUserRbacCache(d.teacherId);

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "user.status_changed",
    resourceType: "user",
    resourceId: d.teacherId,
    reason: d.reason,
    afterState: { status: d.status },
  });

  return NextResponse.json({ ok: true });
}
