import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { invalidateUserRbacCache } from "@/lib/redis";
import { logAudit } from "@/lib/audit";
import { enqueueEmail } from "@/lib/email";

const toggleSchema = z.object({
  teacherId: z.string().uuid(),
  enabled: z.boolean(),
  reason: z.string().trim().min(10, "Reason must be at least 10 characters"),
  requestId: z.string().uuid().optional(),
});

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const [teachersRes, requestsRes, grantsRes] = await Promise.all([
    query(
      `SELECT id, full_name, email, status, video_editor_enabled, preferred_locale
       FROM users WHERE role = 'teacher' ORDER BY full_name ASC`
    ),
    query(
      `SELECT cr.*, u.full_name AS teacher_name, u.email AS teacher_email
       FROM capability_requests cr
       JOIN users u ON u.id = cr.teacher_id
       ORDER BY cr.created_at DESC LIMIT 50`
    ),
    query(
      `SELECT cg.*, t.full_name AS target_name, a.full_name AS actor_name
       FROM capability_grants cg
       JOIN users t ON t.id = cg.target_user_id
       JOIN users a ON a.id = cg.actor_user_id
       ORDER BY cg.created_at DESC LIMIT 30`
    ),
  ]);

  return NextResponse.json({
    teachers: teachersRes.rows,
    requests: requestsRes.rows,
    grants: grantsRes.rows,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = toggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Reason (>= 10 characters) and valid teacherId are required" },
      { status: 400 }
    );
  }

  const target = await withTransaction(async (client) => {
    const tRes = await client.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      preferred_locale: "es" | "en";
      video_editor_enabled: boolean;
    }>(
      `SELECT id, email, full_name, role, preferred_locale, video_editor_enabled
       FROM users WHERE id = $1 FOR UPDATE`,
      [parsed.data.teacherId]
    );
    const userRow = tRes.rows[0];
    if (!userRow) return { kind: "not_found" as const };
    if (userRow.role !== "teacher") {
      return { kind: "invalid_role" as const };
    }

    await client.query(`UPDATE users SET video_editor_enabled = $2 WHERE id = $1`, [
      userRow.id,
      parsed.data.enabled,
    ]);

    await client.query(
      `INSERT INTO capability_grants (target_user_id, capability, granted, actor_user_id, reason)
       VALUES ($1, 'video_editor_enabled', $2, $3, $4)`,
      [userRow.id, parsed.data.enabled, admin.id, parsed.data.reason]
    );

    if (parsed.data.requestId) {
      await client.query(
        `UPDATE capability_requests
         SET status = $2, reviewed_by = $3, review_note = $4, reviewed_at = now()
         WHERE id = $1 AND teacher_id = $5 AND status = 'pending'`,
        [
          parsed.data.requestId,
          parsed.data.enabled ? "approved" : "rejected",
          admin.id,
          parsed.data.reason,
          userRow.id,
        ]
      );
    }

    return { kind: "ok" as const, teacher: userRow };
  });

  if (target.kind === "not_found") {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  if (target.kind === "invalid_role") {
    return NextResponse.json(
      { error: "Video Studio capability toggles apply only to teachers" },
      { status: 400 }
    );
  }
  const teacher = target.teacher;

  await invalidateUserRbacCache(teacher.id);

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "capability.video_editor_toggled",
    resourceType: "user",
    resourceId: teacher.id,
    reason: parsed.data.reason,
    beforeState: { video_editor_enabled: teacher.video_editor_enabled },
    afterState: { video_editor_enabled: parsed.data.enabled },
  });

  await enqueueEmail({
    recipientUserId: teacher.id,
    recipientEmail: teacher.email,
    templateKey: parsed.data.enabled ? "video_studio_enabled" : "video_studio_disabled",
    locale: teacher.preferred_locale,
    payload: { fullName: teacher.full_name, reason: parsed.data.reason },
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, enabled: parsed.data.enabled });
}
