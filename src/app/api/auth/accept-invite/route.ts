import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { hashPassword, sha256Hex } from "@/lib/crypto";
import { createSession, getDefaultPortalPath } from "@/lib/auth";
import { invalidateUserRbacCache } from "@/lib/redis";
import { logAudit } from "@/lib/audit";

const acceptSchema = z.object({
  token: z.string().min(16),
  password: z.string().min(8).max(128),
  consent8968: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = acceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid token or password (min 8 chars)" }, { status: 400 });
  }
  if (parsed.data.consent8968 === false) {
    return NextResponse.json(
      { error: "Debe aceptar el consentimiento informado (Ley N.° 8968).", code: "consent_required" },
      { status: 400 }
    );
  }

  const tokenHash = sha256Hex(parsed.data.token);
  const userRes = await query<{
    id: string;
    role: "superadmin" | "teacher" | "student";
    invite_expires_at: Date;
  }>(
    `SELECT id, role, invite_expires_at
     FROM users
     WHERE invite_token_hash = $1 AND status = 'invited'
     LIMIT 1`,
    [tokenHash]
  );

  const user = userRes.rows[0];
  if (!user || user.invite_expires_at.getTime() < Date.now()) {
    return NextResponse.json({ error: "Invitation token is invalid or expired" }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const consentAccepted = parsed.data.consent8968 === true;
  await query(
    `UPDATE users
     SET password_hash = $2,
         status = 'active',
         invite_token_hash = NULL,
         invite_expires_at = NULL,
         consent_8968_accepted_at = CASE WHEN $3::boolean THEN COALESCE(consent_8968_accepted_at, now()) ELSE consent_8968_accepted_at END,
         consent_8968_version = CASE WHEN $3::boolean THEN 'ley-8968-v1' ELSE consent_8968_version END
     WHERE id = $1`,
    [user.id, passwordHash, consentAccepted]
  );

  await invalidateUserRbacCache(user.id);

  await createSession(user.id, {
    ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
    userAgent: req.headers.get("user-agent"),
  });

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: "system",
    action: "user.invite_accepted",
    resourceType: "user",
    resourceId: user.id,
  }).catch(() => undefined);

  return NextResponse.json({
    ok: true,
    redirectTo: getDefaultPortalPath(user.role),
  });
}
