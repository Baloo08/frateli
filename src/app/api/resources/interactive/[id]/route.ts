import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { query } from "@/lib/db";
import {
  deleteInteractiveResource,
  getInteractiveResourceById,
  sanitizeInteractiveHtml,
  updateInteractiveResource,
} from "@/lib/interactive-resources";
import {
  canManageCourse,
  getCourseIdForLesson,
  lessonBelongsToCourse,
} from "@/lib/permissions";

const uuidSchema = z.string().uuid();

const patchInteractiveSchema = z.object({
  slug: z.string().trim().min(1).max(100).optional(),
  titleEs: z.string().trim().min(2).max(200).optional(),
  titleEn: z.string().trim().min(2).max(200).optional(),
  descriptionEs: z.string().trim().max(2000).optional(),
  descriptionEn: z.string().trim().max(2000).optional(),
  instructionsEs: z.string().trim().max(4000).nullable().optional(),
  instructionsEn: z.string().trim().max(4000).nullable().optional(),
  resourceKind: z.enum(["simulation", "minigame"]).optional(),
  htmlContent: z.string().trim().min(1).max(500_000).optional(),
  courseId: z.string().uuid().nullable().optional(),
  lessonId: z.string().uuid().nullable().optional(),
  isPublished: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(["superadmin", "teacher"]);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resource ID" }, { status: 400 });
  }

  const existing = await getInteractiveResourceById(id);
  if (!existing) {
    return NextResponse.json({ error: "Interactive resource not found" }, { status: 404 });
  }

  if (
    user.role === "teacher" &&
    (!existing.course_id || !(await canManageCourse(user, existing.course_id)))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchInteractiveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const d = parsed.data;
  if (d.htmlContent !== undefined) {
    const cleaned = sanitizeInteractiveHtml(d.htmlContent);
    if (!cleaned) {
      return NextResponse.json(
        { error: "HTML content is empty after sanitization" },
        { status: 400 }
      );
    }
  }

  let nextCourseId = d.courseId !== undefined ? d.courseId : existing.course_id;
  let nextLessonId = d.lessonId !== undefined ? d.lessonId : existing.lesson_id;

  if (d.courseId !== undefined && d.courseId !== existing.course_id && d.lessonId === undefined) {
    nextLessonId = null;
  }

  if (nextLessonId && !nextCourseId) {
    nextCourseId = await getCourseIdForLesson(nextLessonId);
    if (!nextCourseId) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
  }

  if (
    user.role === "teacher" &&
    (!nextCourseId || !(await canManageCourse(user, nextCourseId)))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (nextCourseId) {
    const courseRes = await query(`SELECT 1 FROM courses WHERE id = $1 LIMIT 1`, [
      nextCourseId,
    ]);
    if ((courseRes.rowCount ?? 0) === 0) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }
    if (nextLessonId && !(await lessonBelongsToCourse(nextLessonId, nextCourseId))) {
      return NextResponse.json({ error: "Lesson does not belong to course" }, { status: 403 });
    }
  }

  const updated = await updateInteractiveResource(id, {
    slug: d.slug,
    titleEs: d.titleEs,
    titleEn: d.titleEn,
    descriptionEs: d.descriptionEs,
    descriptionEn: d.descriptionEn,
    instructionsEs: d.instructionsEs,
    instructionsEn: d.instructionsEn,
    resourceKind: d.resourceKind,
    htmlContent: d.htmlContent,
    courseId: nextCourseId,
    lessonId: nextLessonId,
    isPublished: d.isPublished,
  });

  if (!updated) {
    return NextResponse.json({ error: "Interactive resource not found" }, { status: 404 });
  }

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: user.role === "superadmin" ? "admin" : "teach",
    action: "interactive_resource.updated",
    resourceType: "interactive_resource",
    resourceId: updated.id,
    beforeState: {
      slug: existing.slug,
      courseId: existing.course_id,
      lessonId: existing.lesson_id,
      isPublished: existing.is_published,
    },
    afterState: {
      slug: updated.slug,
      courseId: updated.course_id,
      lessonId: updated.lesson_id,
      isPublished: updated.is_published,
    },
  });

  return NextResponse.json({ ok: true, resource: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(["superadmin", "teacher"]);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resource ID" }, { status: 400 });
  }

  const existing = await getInteractiveResourceById(id);
  if (!existing) {
    return NextResponse.json({ error: "Interactive resource not found" }, { status: 404 });
  }

  if (
    user.role === "teacher" &&
    (!existing.course_id || !(await canManageCourse(user, existing.course_id)))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await deleteInteractiveResource(id);

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: user.role === "superadmin" ? "admin" : "teach",
    action: "interactive_resource.deleted",
    resourceType: "interactive_resource",
    resourceId: existing.id,
    beforeState: {
      slug: existing.slug,
      courseId: existing.course_id,
      lessonId: existing.lesson_id,
    },
  });

  return NextResponse.json({ ok: true, deletedId: id });
}
