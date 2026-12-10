import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import {
  canManageCourse,
  lessonBelongsToCourse,
  moduleBelongsToCourse,
} from "@/lib/permissions";
import { query, withTransaction } from "@/lib/db";
import { logAudit } from "@/lib/audit";

const uuidSchema = z.string().uuid();

const curriculumSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_module"),
    titleEs: z.string().trim().min(1),
    titleEn: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("update_module"),
    moduleId: z.string().uuid(),
    titleEs: z.string().trim().min(1),
    titleEn: z.string().trim().min(1),
    isPublished: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("delete_module"),
    moduleId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("move_module"),
    moduleId: z.string().uuid(),
    direction: z.enum(["up", "down"]),
  }),
  z.object({
    action: z.literal("create_lesson"),
    moduleId: z.string().uuid(),
    lessonType: z.enum(["video", "article", "quiz"]),
    titleEs: z.string().trim().min(1),
    titleEn: z.string().trim().min(1),
    contentMdEs: z.string().optional(),
    contentMdEn: z.string().optional(),
    contentLocale: z.enum(["es", "en"]).default("es"),
  }),
  z.object({
    action: z.literal("update_lesson"),
    lessonId: z.string().uuid(),
    lessonType: z.enum(["video", "article", "quiz"]).optional(),
    titleEs: z.string().trim().min(1),
    titleEn: z.string().trim().min(1),
    contentMdEs: z.string().optional(),
    contentMdEn: z.string().optional(),
    contentLocale: z.enum(["es", "en"]).optional(),
    isPublished: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("move_lesson"),
    lessonId: z.string().uuid(),
    direction: z.enum(["up", "down"]),
  }),
  z.object({
    action: z.literal("delete_lesson"),
    lessonId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("submit_review"),
  }),
  z.object({
    action: z.literal("publish_course"),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { id: courseId } = await context.params;
  if (!uuidSchema.safeParse(courseId).success) {
    return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
  }
  if (!(await canManageCourse(user, courseId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = curriculumSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid curriculum action" }, { status: 400 });
  }

  const data = parsed.data;

  if (data.action === "create_module") {
    const maxRes = await query<{ next_order: number }>(
      `SELECT COALESCE(MAX(sort_order) + 1, 0)::int AS next_order FROM modules WHERE course_id = $1`,
      [courseId]
    );
    const modRes = await query<{ id: string }>(
      `INSERT INTO modules (course_id, title_es, title_en, sort_order)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [courseId, data.titleEs, data.titleEn, maxRes.rows[0].next_order]
    );
    return NextResponse.json({ ok: true, moduleId: modRes.rows[0].id }, { status: 201 });
  }

  if (data.action === "update_module") {
    if (!(await moduleBelongsToCourse(data.moduleId, courseId))) {
      return NextResponse.json({ error: "Module does not belong to this course" }, { status: 403 });
    }
    await query(
      `UPDATE modules
       SET title_es = $2,
           title_en = $3,
           is_published = COALESCE($4, is_published)
       WHERE id = $1 AND course_id = $5`,
      [data.moduleId, data.titleEs, data.titleEn, data.isPublished ?? null, courseId]
    );
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.module_updated",
      resourceType: "module",
      resourceId: data.moduleId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "delete_module") {
    if (!(await moduleBelongsToCourse(data.moduleId, courseId))) {
      return NextResponse.json({ error: "Module does not belong to this course" }, { status: 403 });
    }
    await query(`DELETE FROM modules WHERE id = $1 AND course_id = $2`, [
      data.moduleId,
      courseId,
    ]);
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.module_deleted",
      resourceType: "module",
      resourceId: data.moduleId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "move_module") {
    if (!(await moduleBelongsToCourse(data.moduleId, courseId))) {
      return NextResponse.json({ error: "Module does not belong to this course" }, { status: 403 });
    }
    await withTransaction(async (client) => {
      const curRes = await client.query<{ id: string; sort_order: number }>(
        `SELECT id, sort_order FROM modules WHERE id = $1 AND course_id = $2`,
        [data.moduleId, courseId]
      );
      const cur = curRes.rows[0];
      if (!cur) return;

      const op = data.direction === "up" ? "<" : ">";
      const ord = data.direction === "up" ? "DESC" : "ASC";
      const neighborRes = await client.query<{ id: string; sort_order: number }>(
        `SELECT id, sort_order FROM modules
         WHERE course_id = $1 AND sort_order ${op} $2
         ORDER BY sort_order ${ord} LIMIT 1`,
        [courseId, cur.sort_order]
      );
      const neighbor = neighborRes.rows[0];
      if (!neighbor) return;

      await client.query(`UPDATE modules SET sort_order = $2 WHERE id = $1`, [
        cur.id,
        neighbor.sort_order,
      ]);
      await client.query(`UPDATE modules SET sort_order = $2 WHERE id = $1`, [
        neighbor.id,
        cur.sort_order,
      ]);
    });
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.module_reordered",
      resourceType: "course",
      resourceId: courseId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "create_lesson") {
    if (!(await moduleBelongsToCourse(data.moduleId, courseId))) {
      return NextResponse.json({ error: "Module does not belong to this course" }, { status: 403 });
    }
    const maxRes = await query<{ next_order: number }>(
      `SELECT COALESCE(MAX(sort_order) + 1, 0)::int AS next_order FROM lessons WHERE module_id = $1`,
      [data.moduleId]
    );
    const lesRes = await query<{ id: string }>(
      `INSERT INTO lessons (module_id, lesson_type, title_es, title_en, content_md_es, content_md_en, content_locale, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        data.moduleId,
        data.lessonType,
        data.titleEs,
        data.titleEn,
        data.contentMdEs ?? "",
        data.contentMdEn ?? "",
        data.contentLocale,
        maxRes.rows[0].next_order,
      ]
    );
    return NextResponse.json({ ok: true, lessonId: lesRes.rows[0].id }, { status: 201 });
  }

  if (data.action === "update_lesson") {
    if (!(await lessonBelongsToCourse(data.lessonId, courseId))) {
      return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
    }
    await query(
      `UPDATE lessons l
       SET lesson_type = COALESCE($2, l.lesson_type),
           title_es = $3,
           title_en = $4,
           content_md_es = COALESCE($5, l.content_md_es),
           content_md_en = COALESCE($6, l.content_md_en),
           content_locale = COALESCE($7, l.content_locale),
           is_published = COALESCE($8, l.is_published)
       FROM modules m
       WHERE l.id = $1 AND l.module_id = m.id AND m.course_id = $9`,
      [
        data.lessonId,
        data.lessonType ?? null,
        data.titleEs,
        data.titleEn,
        data.contentMdEs ?? null,
        data.contentMdEn ?? null,
        data.contentLocale ?? null,
        data.isPublished ?? null,
        courseId,
      ]
    );
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.lesson_updated",
      resourceType: "lesson",
      resourceId: data.lessonId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "move_lesson") {
    if (!(await lessonBelongsToCourse(data.lessonId, courseId))) {
      return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
    }
    await withTransaction(async (client) => {
      const curRes = await client.query<{ id: string; module_id: string; sort_order: number }>(
        `SELECT l.id, l.module_id, l.sort_order
         FROM lessons l
         JOIN modules m ON m.id = l.module_id
         WHERE l.id = $1 AND m.course_id = $2`,
        [data.lessonId, courseId]
      );
      const cur = curRes.rows[0];
      if (!cur) return;

      const op = data.direction === "up" ? "<" : ">";
      const ord = data.direction === "up" ? "DESC" : "ASC";
      const neighborRes = await client.query<{ id: string; sort_order: number }>(
        `SELECT id, sort_order FROM lessons
         WHERE module_id = $1 AND sort_order ${op} $2
         ORDER BY sort_order ${ord} LIMIT 1`,
        [cur.module_id, cur.sort_order]
      );
      const neighbor = neighborRes.rows[0];
      if (!neighbor) return;

      await client.query(`UPDATE lessons SET sort_order = $2 WHERE id = $1`, [cur.id, neighbor.sort_order]);
      await client.query(`UPDATE lessons SET sort_order = $2 WHERE id = $1`, [neighbor.id, cur.sort_order]);
    });

    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.reordered",
      resourceType: "course",
      resourceId: courseId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "delete_lesson") {
    if (!(await lessonBelongsToCourse(data.lessonId, courseId))) {
      return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
    }
    await query(
      `DELETE FROM lessons l USING modules m
       WHERE l.module_id = m.id AND l.id = $1 AND m.course_id = $2`,
      [data.lessonId, courseId]
    );
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "curriculum.lesson_deleted",
      resourceType: "lesson",
      resourceId: data.lessonId,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "submit_review") {
    const cRes = await query<{
      id: string;
      status: string;
      title_es: string;
      title_en: string;
    }>(`SELECT id, status, title_es, title_en FROM courses WHERE id = $1 LIMIT 1`, [courseId]);
    const course = cRes.rows[0];
    if (!course) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }
    if (!course.title_es.trim() || !course.title_en.trim()) {
      return NextResponse.json(
        { error: "Course requires both ES and EN titles before review" },
        { status: 400 }
      );
    }

    await query(
      `UPDATE courses
       SET status = 'pending_review'
       WHERE id = $1 AND status = 'draft'`,
      [courseId]
    );

    const vttRes = await query<{ missing_vtt: string }>(
      `SELECT COUNT(*)::text AS missing_vtt
       FROM lessons l
       JOIN modules m ON m.id = l.module_id
       LEFT JOIN video_assets va ON va.id = l.video_asset_id
       WHERE m.course_id = $1
         AND l.lesson_type = 'video'
         AND (va.id IS NULL OR (va.vtt_es_key IS NULL AND va.vtt_en_key IS NULL))`,
      [courseId]
    );
    const vttWarnings = Number(vttRes.rows[0]?.missing_vtt ?? "0");

    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "course.submitted_review",
      resourceType: "course",
      resourceId: courseId,
      afterState: { status: "pending_review", vttWarnings },
    });

    const adminsRes = await query<{ id: string }>(
      `SELECT id FROM users WHERE role = 'superadmin' AND status = 'active'`
    ).catch(() => ({ rows: [] }));
    for (const admin of adminsRes.rows) {
      await query(
        `INSERT INTO notifications (user_id, type, title_es, title_en, link_path)
         VALUES ($1, 'course_submitted_review', $2, $3, '/admin/courses')`,
        [
          admin.id,
          `Curso enviado a revisión: ${course.title_es}`,
          `Course submitted for review: ${course.title_en}`,
        ]
      ).catch(() => undefined);
    }

    return NextResponse.json({ ok: true, status: "pending_review", vttWarnings });
  }

  if (data.action === "publish_course") {
    if (user.role !== "superadmin" && user.canPublishCourses !== true) {
      return NextResponse.json(
        { error: "Forbidden: can_publish_courses capability required" },
        { status: 403 }
      );
    }
    await query(
      `UPDATE courses
       SET status = 'published',
           enabled_by = COALESCE(enabled_by, $2),
           enabled_at = COALESCE(enabled_at, now())
       WHERE id = $1`,
      [courseId, user.id]
    );
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "course.enabled",
      resourceType: "course",
      resourceId: courseId,
      afterState: { status: "published" },
    });
    return NextResponse.json({ ok: true, status: "published" });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
