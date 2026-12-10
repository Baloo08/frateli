import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { invalidateUserRbacCache } from "@/lib/redis";

const createSuperadminSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(10).max(128).optional(),
});

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const res = await query<{
    id: string;
    email: string;
    full_name: string;
    status: string;
    last_login_at: string | null;
    created_at: string;
  }>(
    `SELECT id, email, full_name, status, last_login_at, created_at
     FROM users
     WHERE role = 'superadmin'
     ORDER BY created_at ASC`
  );

  return NextResponse.json({ superadmins: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const actor = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = createSuperadminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid superadmin payload" }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  const existingRes = await query<{ id: string; role: string }>(
    `SELECT id, role FROM users WHERE email = $1 LIMIT 1`,
    [email]
  );

  if (existingRes.rows[0]) {
    const targetId = existingRes.rows[0].id;
    const passwordHash = parsed.data.password
      ? await hashPassword(parsed.data.password)
      : null;

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users
         SET role = 'superadmin',
             status = 'active',
             video_editor_enabled = true,
             password_hash = COALESCE($2, password_hash),
             full_name = COALESCE($3, full_name),
             updated_at = now()
         WHERE id = $1`,
        [targetId, passwordHash, parsed.data.fullName ?? null]
      );
    });

    await invalidateUserRbacCache(targetId).catch(() => undefined);
    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      portalContext: "admin",
      action: "admin.superadmin_promoted",
      resourceType: "user",
      resourceId: targetId,
      metadata: { email },
    });

    return NextResponse.json({ id: targetId, email, action: "promoted" });
  }

  if (!parsed.data.password) {
    return NextResponse.json(
      { error: "Password (min 10 chars) is required for a new superadmin user" },
      { status: 400 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const fullName = parsed.data.fullName ?? "Superadmin Frateli";

  const created = await query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled, created_by)
     VALUES ($1, $2, $3, 'superadmin', 'active', 'es', true, $4)
     RETURNING id`,
    [email, passwordHash, fullName, actor.id]
  );
  const newId = created.rows[0].id;

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    portalContext: "admin",
    action: "admin.superadmin_created",
    resourceType: "user",
    resourceId: newId,
    metadata: { email },
  });

  return NextResponse.json({ id: newId, email, action: "created" }, { status: 201 });
}
