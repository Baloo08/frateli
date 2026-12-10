import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { enqueueEmail } from "@/lib/email";
import { getAppBaseUrl } from "@/lib/env";

const reqSchema = z.object({
  justification: z.string().trim().min(10, "Justification must be at least 10 characters"),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["teacher"]);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  if (user.videoEditorEnabled) {
    return NextResponse.json({ ok: true, alreadyEnabled: true });
  }

  const body = await req.json().catch(() => null);
  const parsed = reqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Justification (>= 10 characters) is required" }, { status: 400 });
  }

  const existing = await query(
    `SELECT id FROM capability_requests
     WHERE teacher_id = $1 AND capability = 'video_editor_enabled' AND status = 'pending'`,
    [user.id]
  );
  if (existing.rowCount && existing.rowCount > 0) {
    return NextResponse.json({ ok: true, pending: true });
  }

  const res = await query<{ id: string }>(
    `INSERT INTO capability_requests (teacher_id, capability, justification)
     VALUES ($1, 'video_editor_enabled', $2) RETURNING id`,
    [user.id, parsed.data.justification]
  );

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: "teach",
    action: "capability.studio_requested",
    resourceType: "capability_request",
    resourceId: res.rows[0].id,
    reason: parsed.data.justification,
  });

  const adminsRes = await query<{
    id: string;
    email: string;
    preferred_locale: "es" | "en";
  }>(
    `SELECT id, email, preferred_locale
     FROM users
     WHERE role = 'superadmin' AND status = 'active'`
  ).catch(() => ({ rows: [] }));

  for (const admin of adminsRes.rows) {
    await enqueueEmail({
      recipientUserId: admin.id,
      recipientEmail: admin.email,
      templateKey: "video_studio_requested",
      locale: admin.preferred_locale === "en" ? "en" : "es",
      payload: {
        teacherName: user.fullName,
        teacherEmail: user.email,
        justification: parsed.data.justification,
        reviewUrl: `${getAppBaseUrl()}/admin/studio-access`,
      },
    }).catch(() => undefined);

    await query(
      `INSERT INTO notifications (user_id, type, title_es, title_en, link_path)
       VALUES ($1, 'video_studio_requested', $2, $3, '/admin/studio-access')`,
      [
        admin.id,
        `Solicitud de Video Studio de ${user.fullName}`,
        `Video Studio access request from ${user.fullName}`,
      ]
    ).catch(() => undefined);
  }

  return NextResponse.json({ ok: true, requestId: res.rows[0].id }, { status: 201 });
}
