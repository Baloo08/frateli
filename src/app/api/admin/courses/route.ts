import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { enqueueEmail } from "@/lib/email";
import { getAppBaseUrl } from "@/lib/env";

const createCourseSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  titleEs: z.string().trim().min(3),
  titleEn: z.string().trim().min(3),
  descriptionEs: z.string().trim().min(5),
  descriptionEn: z.string().trim().min(5),
  contentLocale: z.enum(["es", "en"]).default("es"),
  passingGradePct: z.coerce.number().min(1).max(100).default(70),
  teacherId: z.string().uuid().optional(),
  publishNow: z.boolean().default(true),
});

const patchCourseSchema = z.object({
  courseId: z.string().uuid(),
  status: z.enum(["draft", "pending_review", "published", "archived"]).optional(),
  assignTeacherId: z.string().uuid().optional(),
  removeTeacherId: z.string().uuid().optional(),
  setPrimaryTeacherId: z.string().uuid().optional(),
  reason: z.string().optional(),
});

async function isEligibleCourseInstructor(userId: string): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM users WHERE id = $1 AND role IN ('teacher', 'superadmin') AND status = 'active' LIMIT 1`,
    [userId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const res = await query(
    `SELECT c.*,
            COALESCE(
              (
                SELECT json_agg(
                  json_build_object(
                    'id', u.id,
                    'fullName', u.full_name,
                    'email', u.email,
                    'isPrimary', ct.is_primary
                  )
                  ORDER BY ct.is_primary DESC, u.full_name ASC
                )
                FROM course_teachers ct
                JOIN users u ON u.id = ct.teacher_id
                WHERE ct.course_id = c.id
              ),
              '[]'::json
            ) AS teachers,
            (
              SELECT COUNT(*)::int
              FROM enrollments e
              WHERE e.course_id = c.id AND e.status <> 'dropped'
            ) AS active_enrollments,
            (
              SELECT COUNT(*)::int
              FROM lessons l
              JOIN modules m ON m.id = l.module_id
              LEFT JOIN video_assets va ON va.id = l.video_asset_id
              WHERE m.course_id = c.id
                AND l.lesson_type = 'video'
                AND (va.id IS NULL OR (va.vtt_es_key IS NULL AND va.vtt_en_key IS NULL))
            ) AS missing_vtt_count
     FROM courses c
     ORDER BY c.created_at DESC`
  );

  const courses = res.rows.map((row) => ({
    ...row,
    a11yWarnings: Number((row as { missing_vtt_count?: number }).missing_vtt_count ?? 0),
  }));

  return NextResponse.json({ courses });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = createCourseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid course payload" }, { status: 400 });
  }

  if (parsed.data.teacherId && !(await isEligibleCourseInstructor(parsed.data.teacherId))) {
    return NextResponse.json(
      { error: "Assigned instructor must be an active teacher or superadmin" },
      { status: 400 }
    );
  }

  const status = parsed.data.publishNow ? "published" : "draft";

  const courseId = await withTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO courses (
         slug, title_es, title_en, description_es, description_en, content_locale,
         passing_grade_pct, status, created_by, enabled_by, enabled_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        parsed.data.slug,
        parsed.data.titleEs,
        parsed.data.titleEn,
        parsed.data.descriptionEs,
        parsed.data.descriptionEn,
        parsed.data.contentLocale,
        parsed.data.passingGradePct,
        status,
        admin.id,
        parsed.data.publishNow ? admin.id : null,
        parsed.data.publishNow ? new Date() : null,
      ]
    );
    const id = res.rows[0].id;

    if (parsed.data.teacherId) {
      await client.query(
        `INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
         VALUES ($1, $2, true, $3)`,
        [id, parsed.data.teacherId, admin.id]
      );
    }

    return id;
  });

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: parsed.data.publishNow ? "course.enabled" : "course.created",
    resourceType: "course",
    resourceId: courseId,
    afterState: { slug: parsed.data.slug, status },
  });

  return NextResponse.json({ ok: true, courseId }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = patchCourseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const courseRes = await query<{
    id: string;
    status: string;
    title_es: string;
    title_en: string;
  }>(`SELECT id, status, title_es, title_en FROM courses WHERE id = $1 LIMIT 1`, [
    parsed.data.courseId,
  ]);
  const existingCourse = courseRes.rows[0];
  if (!existingCourse) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  if (parsed.data.assignTeacherId && !(await isEligibleCourseInstructor(parsed.data.assignTeacherId))) {
    return NextResponse.json(
      { error: "Assigned instructor must be an active teacher or superadmin" },
      { status: 400 }
    );
  }

  if (parsed.data.setPrimaryTeacherId && !(await isEligibleCourseInstructor(parsed.data.setPrimaryTeacherId))) {
    return NextResponse.json(
      { error: "Primary instructor must be an active teacher or superadmin" },
      { status: 400 }
    );
  }

  if (
    parsed.data.status === "draft" &&
    existingCourse.status === "pending_review" &&
    (!parsed.data.reason || parsed.data.reason.trim().length < 5)
  ) {
    return NextResponse.json(
      { error: "A rejection reason (>= 5 characters) is required when returning a course to draft" },
      { status: 400 }
    );
  }

  if (parsed.data.status) {
    await query(
      `UPDATE courses
       SET status = $2,
           enabled_by = CASE WHEN $2 = 'published' THEN $3 ELSE enabled_by END,
           enabled_at = CASE WHEN $2 = 'published' THEN now() ELSE enabled_at END
       WHERE id = $1`,
      [parsed.data.courseId, parsed.data.status, admin.id]
    );

    const auditAction =
      parsed.data.status === "published"
        ? "course.enabled"
        : parsed.data.status === "archived"
        ? "course.archived"
        : parsed.data.status === "draft" && existingCourse.status === "pending_review"
        ? "course.rejected"
        : "course.status_changed";

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: auditAction,
      resourceType: "course",
      resourceId: parsed.data.courseId,
      reason: parsed.data.reason?.trim() || null,
      beforeState: { status: existingCourse.status },
      afterState: { status: parsed.data.status },
    });

    if (
      parsed.data.status === "published" ||
      (parsed.data.status === "draft" && existingCourse.status === "pending_review")
    ) {
      const teachersRes = await query<{
        id: string;
        email: string;
        full_name: string;
        preferred_locale: "es" | "en";
      }>(
        `SELECT u.id, u.email, u.full_name, u.preferred_locale
         FROM course_teachers ct
         JOIN users u ON u.id = ct.teacher_id
         WHERE ct.course_id = $1 AND u.status = 'active'`,
        [parsed.data.courseId]
      );

      for (const teacher of teachersRes.rows) {
        const courseTitle =
          teacher.preferred_locale === "en" ? existingCourse.title_en : existingCourse.title_es;

        if (parsed.data.status === "published") {
          await enqueueEmail({
            recipientUserId: teacher.id,
            recipientEmail: teacher.email,
            templateKey: "course_published",
            locale: teacher.preferred_locale,
            payload: {
              fullName: teacher.full_name,
              courseTitle,
              courseUrl: `${getAppBaseUrl()}/learn/courses/${parsed.data.courseId}`,
            },
          }).catch(() => undefined);
        } else {
          const notes = parsed.data.reason?.trim() || "";
          await enqueueEmail({
            recipientUserId: teacher.id,
            recipientEmail: teacher.email,
            templateKey: "course_rejected",
            locale: teacher.preferred_locale,
            payload: {
              fullName: teacher.full_name,
              courseTitle,
              reviewNotes: notes,
              curriculumUrl: `${getAppBaseUrl()}/teach/courses/${parsed.data.courseId}`,
            },
          }).catch(() => undefined);

          await query(
            `INSERT INTO notifications (user_id, type, title_es, title_en, link_path)
             VALUES ($1, 'course_rejected', $2, $3, $4)`,
            [
              teacher.id,
              `Curso devuelto a borrador: ${existingCourse.title_es}`,
              `Course returned to draft: ${existingCourse.title_en}`,
              `/teach/courses/${parsed.data.courseId}`,
            ]
          ).catch(() => undefined);
        }
      }
    }
  }

  if (parsed.data.assignTeacherId) {
    await query(
      `INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
       SELECT $1, $2, NOT EXISTS (SELECT 1 FROM course_teachers WHERE course_id = $1 AND is_primary = true), $3
       ON CONFLICT (course_id, teacher_id) DO NOTHING`,
      [parsed.data.courseId, parsed.data.assignTeacherId, admin.id]
    );

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "course.teacher_assigned",
      resourceType: "course_teacher",
      resourceId: `${parsed.data.courseId}:${parsed.data.assignTeacherId}`,
    });
  }

  if (parsed.data.removeTeacherId) {
    const delRes = await query(
      `DELETE FROM course_teachers WHERE course_id = $1 AND teacher_id = $2`,
      [parsed.data.courseId, parsed.data.removeTeacherId]
    );
    if ((delRes.rowCount ?? 0) > 0) {
      await logAudit({
        actorId: admin.id,
        actorRole: admin.role,
        portalContext: "admin",
        action: "course.teacher_removed",
        resourceType: "course_teacher",
        resourceId: `${parsed.data.courseId}:${parsed.data.removeTeacherId}`,
      });
    }
  }

  if (parsed.data.setPrimaryTeacherId) {
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
         VALUES ($1, $2, false, $3)
         ON CONFLICT (course_id, teacher_id) DO NOTHING`,
        [parsed.data.courseId, parsed.data.setPrimaryTeacherId, admin.id]
      );
      await client.query(
        `UPDATE course_teachers SET is_primary = false WHERE course_id = $1 AND is_primary = true`,
        [parsed.data.courseId]
      );
      await client.query(
        `UPDATE course_teachers SET is_primary = true WHERE course_id = $1 AND teacher_id = $2`,
        [parsed.data.courseId, parsed.data.setPrimaryTeacherId]
      );
    });

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "course.primary_teacher_updated",
      resourceType: "course_teacher",
      resourceId: `${parsed.data.courseId}:${parsed.data.setPrimaryTeacherId}`,
    });
  }

  return NextResponse.json({ ok: true });
}
