import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { query } from "@/lib/db";
import {
  createInteractiveResource,
  listInteractiveResources,
  sanitizeInteractiveHtml,
} from "@/lib/interactive-resources";
import {
  canManageCourse,
  getCourseIdForLesson,
  lessonBelongsToCourse,
} from "@/lib/permissions";

const getQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  lessonId: z.string().uuid().optional(),
  kind: z.enum(["simulation", "minigame"]).optional(),
});

const createInteractiveSchema = z.object({
  slug: z.string().trim().min(1).max(100).optional(),
  titleEs: z.string().trim().min(2).max(200),
  titleEn: z.string().trim().min(2).max(200),
  descriptionEs: z.string().trim().max(2000).default(""),
  descriptionEn: z.string().trim().max(2000).default(""),
  instructionsEs: z.string().trim().max(4000).nullable().optional(),
  instructionsEn: z.string().trim().max(4000).nullable().optional(),
  resourceKind: z.enum(["simulation", "minigame"]),
  htmlContent: z.string().trim().min(1).max(500_000),
  topicPrompt: z.string().trim().max(1000).nullable().optional(),
  sourceProvider: z.enum(["ai_generated", "manual"]).default("manual"),
  courseId: z.string().uuid().nullable().optional(),
  lessonId: z.string().uuid().nullable().optional(),
  isPublished: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(["superadmin", "teacher"]);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { searchParams } = req.nextUrl;
  const parsed = getQuerySchema.safeParse({
    courseId: searchParams.get("courseId") || undefined,
    lessonId: searchParams.get("lessonId") || undefined,
    kind: searchParams.get("kind") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query parameters" }, { status: 400 });
  }

  const { courseId, lessonId, kind } = parsed.data;

  if (courseId && !(await canManageCourse(user, courseId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (lessonId && !courseId && user.role === "teacher") {
    const lessonCourseId = await getCourseIdForLesson(lessonId);
    if (!lessonCourseId || !(await canManageCourse(user, lessonCourseId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const resources = await listInteractiveResources({
    courseId,
    lessonId,
    kind,
    teacherId: user.role === "teacher" && !courseId ? user.id : undefined,
    includeCourseMeta: true,
  });

  return NextResponse.json({ ok: true, resources });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin", "teacher"]);
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = createInteractiveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid interactive resource payload" }, { status: 400 });
  }

  const d = parsed.data;
  const cleanedHtml = sanitizeInteractiveHtml(d.htmlContent);
  if (!cleanedHtml) {
    return NextResponse.json(
      { error: "HTML content is empty after sanitization" },
      { status: 400 }
    );
  }

  let resolvedCourseId = d.courseId ?? null;
  const resolvedLessonId = d.lessonId ?? null;

  if (resolvedLessonId && !resolvedCourseId) {
    resolvedCourseId = await getCourseIdForLesson(resolvedLessonId);
    if (!resolvedCourseId) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
  }

  if (user.role === "teacher") {
    if (!resolvedCourseId || !(await canManageCourse(user, resolvedCourseId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (resolvedCourseId) {
    const courseRes = await query(`SELECT 1 FROM courses WHERE id = $1 LIMIT 1`, [
      resolvedCourseId,
    ]);
    if ((courseRes.rowCount ?? 0) === 0) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }
    if (resolvedLessonId && !(await lessonBelongsToCourse(resolvedLessonId, resolvedCourseId))) {
      return NextResponse.json({ error: "Lesson does not belong to course" }, { status: 403 });
    }
  }

  const resource = await createInteractiveResource({
    slug: d.slug,
    titleEs: d.titleEs,
    titleEn: d.titleEn,
    descriptionEs: d.descriptionEs,
    descriptionEn: d.descriptionEn,
    instructionsEs: d.instructionsEs ?? null,
    instructionsEn: d.instructionsEn ?? null,
    resourceKind: d.resourceKind,
    htmlContent: cleanedHtml,
    topicPrompt: d.topicPrompt ?? null,
    sourceProvider: d.sourceProvider,
    courseId: resolvedCourseId,
    lessonId: resolvedLessonId,
    createdBy: user.id,
    isPublished: d.isPublished,
  });

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: user.role === "superadmin" ? "admin" : "teach",
    action: "interactive_resource.created",
    resourceType: "interactive_resource",
    resourceId: resource.id,
    afterState: {
      slug: resource.slug,
      resourceKind: resource.resource_kind,
      courseId: resource.course_id,
      lessonId: resource.lesson_id,
      sourceProvider: resource.source_provider,
    },
  });

  return NextResponse.json({ ok: true, id: resource.id, resource }, { status: 201 });
}
