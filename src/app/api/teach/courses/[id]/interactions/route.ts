import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import {
  canAccessCourseAsStudent,
  canManageCourse,
  lessonBelongsToCourse,
} from "@/lib/permissions";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";

const uuidSchema = z.string().uuid();

const interactionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("post_discussion"),
    lessonId: z.string().uuid().optional().nullable(),
    parentId: z.string().uuid().optional().nullable(),
    body: z.string().trim().min(1).max(4000),
    contentLocale: z.enum(["es", "en"]).default("es"),
  }),
  z.object({
    action: z.literal("send_dm"),
    recipientId: z.string().uuid(),
    body: z.string().trim().min(1).max(4000),
    contentLocale: z.enum(["es", "en"]).default("es"),
  }),
  z.object({
    action: z.literal("moderate_discussion"),
    discussionId: z.string().uuid(),
    isPinned: z.boolean().optional(),
    isResolved: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("send_announcement"),
    body: z.string().trim().min(1).max(4000),
    contentLocale: z.enum(["es", "en"]).default("es"),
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
  if (!(await canAccessCourseAsStudent(user, courseId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = interactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid interaction payload" }, { status: 400 });
  }

  const d = parsed.data;
  if (d.action === "post_discussion") {
    if (d.lessonId && !(await lessonBelongsToCourse(d.lessonId, courseId))) {
      return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
    }
    if (d.parentId) {
      const parentRes = await query(
        `SELECT 1 FROM course_discussions WHERE id = $1 AND course_id = $2 LIMIT 1`,
        [d.parentId, courseId]
      );
      if (!parentRes.rowCount) {
        return NextResponse.json(
          { error: "Parent discussion does not belong to this course" },
          { status: 403 }
        );
      }
    }
    const res = await query<{ id: string }>(
      `INSERT INTO course_discussions (course_id, lesson_id, parent_id, author_id, content_locale, body)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [courseId, d.lessonId ?? null, d.parentId ?? null, user.id, d.contentLocale, d.body]
    );
    return NextResponse.json({ ok: true, id: res.rows[0].id }, { status: 201 });
  }

  if (d.action === "moderate_discussion") {
    if (!(await canManageCourse(user, courseId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const upd = await query<{ id: string; is_pinned: boolean; is_resolved: boolean }>(
      `UPDATE course_discussions
       SET is_pinned = COALESCE($3, is_pinned),
           is_resolved = COALESCE($4, is_resolved)
       WHERE id = $1 AND course_id = $2
       RETURNING id, is_pinned, is_resolved`,
      [d.discussionId, courseId, d.isPinned ?? null, d.isResolved ?? null]
    );
    if (!upd.rowCount) {
      return NextResponse.json({ error: "Discussion post not found in this course" }, { status: 404 });
    }
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "discussion.moderated",
      resourceType: "course_discussion",
      resourceId: d.discussionId,
      afterState: {
        isPinned: upd.rows[0].is_pinned,
        isResolved: upd.rows[0].is_resolved,
      },
    }).catch(() => undefined);

    return NextResponse.json({
      ok: true,
      id: upd.rows[0].id,
      isPinned: upd.rows[0].is_pinned,
      isResolved: upd.rows[0].is_resolved,
    });
  }

  if (d.action === "send_announcement") {
    if (!(await canManageCourse(user, courseId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const res = await query<{ id: string }>(
      `INSERT INTO course_discussions (course_id, author_id, content_locale, body, is_pinned)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id`,
      [courseId, user.id, d.contentLocale, d.body]
    );
    const studentsRes = await query<{ student_id: string }>(
      `SELECT student_id FROM enrollments WHERE course_id = $1 AND status = 'active'`,
      [courseId]
    ).catch(() => ({ rows: [] }));
    for (const s of studentsRes.rows) {
      await query(
        `INSERT INTO notifications (user_id, type, title_es, title_en, link_path)
         VALUES ($1, 'course_announcement', $2, $3, $4)`,
        [
          s.student_id,
          `Nuevo aviso del curso: ${d.body.slice(0, 80)}`,
          `New course announcement: ${d.body.slice(0, 80)}`,
          `/learn/courses/${courseId}/interactions`,
        ]
      ).catch(() => undefined);
    }
    return NextResponse.json({ ok: true, id: res.rows[0].id }, { status: 201 });
  }

  if (d.recipientId === user.id) {
    return NextResponse.json({ error: "Cannot message yourself" }, { status: 400 });
  }

  const participantRes = await query(
    `SELECT 1 FROM course_teachers WHERE course_id = $1 AND teacher_id = $2
     UNION ALL
     SELECT 1 FROM enrollments WHERE course_id = $1 AND student_id = $2 AND status <> 'dropped'
     LIMIT 1`,
    [courseId, d.recipientId]
  );
  if (!participantRes.rowCount) {
    return NextResponse.json(
      { error: "Recipient is not a participant of this course" },
      { status: 403 }
    );
  }

  const res = await query<{ id: string }>(
    `INSERT INTO direct_messages (course_id, sender_id, recipient_id, content_locale, body)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [courseId, user.id, d.recipientId, d.contentLocale, d.body]
  );
  return NextResponse.json({ ok: true, id: res.rows[0].id }, { status: 201 });
}
