import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { createSession, getCurrentUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/redis";
import { logAudit } from "@/lib/audit";

const baseCheckoutSchema = z.object({
  courseIds: z.array(z.string().uuid()).min(1).max(10),
  consent8968: z.literal(true),
});

const guestCheckoutSchema = baseCheckoutSchema.extend({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  preferredLocale: z.enum(["es", "en"]).default("es"),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const allowed = await checkRateLimit(`checkout:${ip}`, 10, 60);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const existingUser = await getCurrentUser().catch(() => null);

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid checkout payload" }, { status: 400 });
  }

  if ((body as Record<string, unknown>).consent8968 !== true) {
    return NextResponse.json(
      {
        error: "Debe aceptar el consentimiento informado (Ley N.° 8968).",
        code: "consent_required",
      },
      { status: 400 }
    );
  }

  const parsed = existingUser
    ? baseCheckoutSchema.safeParse(body)
    : guestCheckoutSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid checkout payload" }, { status: 400 });
  }

  const uniqueCourseIds = Array.from(new Set(parsed.data.courseIds));

  const publishedCourses = await query<{ id: string }>(
    `SELECT id FROM courses WHERE id = ANY($1::uuid[]) AND status = 'published'`,
    [uniqueCourseIds]
  );

  if (publishedCourses.rows.length !== uniqueCourseIds.length) {
    return NextResponse.json(
      { error: "One or more selected courses are not available" },
      { status: 404 }
    );
  }

  if (!existingUser) {
    const guestData = parsed.data as z.infer<typeof guestCheckoutSchema>;
    const normalizedEmail = guestData.email.trim().toLowerCase();
    const existsRes = await query(`SELECT 1 FROM users WHERE email = $1`, [normalizedEmail]);
    if (existsRes.rowCount && existsRes.rowCount > 0) {
      return NextResponse.json(
        {
          error: "Email already registered. Please sign in to continue.",
          code: "email_exists",
        },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(guestData.password);

    const newUserId = await withTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (
           email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled,
           consent_8968_accepted_at, consent_8968_version
         )
         VALUES ($1, $2, $3, 'student', 'active', $4, false, now(), 'ley-8968-v1')
         RETURNING id`,
        [normalizedEmail, passwordHash, guestData.fullName, guestData.preferredLocale]
      );
      const userId = inserted.rows[0].id;

      for (const courseId of uniqueCourseIds) {
        await client.query(
          `INSERT INTO enrollments (student_id, course_id, status)
           VALUES ($1, $2, 'active')
           ON CONFLICT (student_id, course_id)
           DO UPDATE SET status = CASE WHEN enrollments.status = 'dropped' THEN 'active' ELSE enrollments.status END`,
          [userId, courseId]
        );
      }

      return userId;
    });

    await createSession(newUserId, {
      ipAddress: ip,
      userAgent: req.headers.get("user-agent"),
    });

    await logAudit({
      actorId: newUserId,
      actorRole: "student",
      portalContext: "learn",
      action: "checkout.enrolled",
      resourceType: "enrollment",
      resourceId: uniqueCourseIds[0],
      ipAddress: ip,
      metadata: { courseIds: uniqueCourseIds, isNewUser: true, consentVersion: "ley-8968-v1" },
    }).catch(() => undefined);

    return NextResponse.json(
      {
        ok: true,
        enrolledCourseIds: uniqueCourseIds,
        redirectTo: `/learn/courses/${uniqueCourseIds[0]}`,
      },
      { status: 201 }
    );
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
       SET consent_8968_accepted_at = COALESCE(consent_8968_accepted_at, now()),
           consent_8968_version = COALESCE(consent_8968_version, 'ley-8968-v1')
       WHERE id = $1`,
      [existingUser.id]
    );

    for (const courseId of uniqueCourseIds) {
      await client.query(
        `INSERT INTO enrollments (student_id, course_id, status)
         VALUES ($1, $2, 'active')
         ON CONFLICT (student_id, course_id)
         DO UPDATE SET status = CASE WHEN enrollments.status = 'dropped' THEN 'active' ELSE enrollments.status END`,
        [existingUser.id, courseId]
      );
    }
  });

  await logAudit({
    actorId: existingUser.id,
    actorRole: existingUser.role,
    portalContext: "learn",
    action: "checkout.enrolled",
    resourceType: "enrollment",
    resourceId: uniqueCourseIds[0],
    ipAddress: ip,
    metadata: { courseIds: uniqueCourseIds, isNewUser: false, consentVersion: "ley-8968-v1" },
  }).catch(() => undefined);

  return NextResponse.json(
    {
      ok: true,
      enrolledCourseIds: uniqueCourseIds,
      redirectTo: `/learn/courses/${uniqueCourseIds[0]}`,
    },
    { status: 200 }
  );
}
