import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiStudioAccess } from "@/lib/auth";
import { canManageCourse, getCourseIdForLesson, lessonBelongsToCourse } from "@/lib/permissions";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";

const uuidSchema = z.string().uuid();

const patchProjectSchema = z.object({
  title: z.string().trim().min(1).optional(),
  courseId: z.string().uuid().nullable().optional(),
  lessonId: z.string().uuid().nullable().optional(),
  edlJson: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireApiStudioAccess();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return NextResponse.json({ error: "Invalid projectId" }, { status: 400 });
  }

  const projRes = await query<{
    id: string;
    owner_id: string;
    course_id: string | null;
    lesson_id: string | null;
    title: string;
    content_locale: "es" | "en";
    edl_json: unknown;
    source_uploads_json: unknown;
    status: string;
    latest_asset_id: string | null;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT id, owner_id, course_id, lesson_id, title, content_locale,
            edl_json, source_uploads_json, status, latest_asset_id, created_at, updated_at
     FROM video_projects
     WHERE id = $1
     LIMIT 1`,
    [projectId]
  );

  const project = projRes.rows[0];
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (project.owner_id !== user.id && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const assetRes = project.latest_asset_id
    ? await query(
        `SELECT id, project_id, storage_driver, source_provider, raw_object_key,
                hls_master_key, mp4_fallback_key, vtt_es_key, vtt_en_key,
                duration_sec, total_size_bytes::text, status, created_at, updated_at
         FROM video_assets
         WHERE id = $1
         LIMIT 1`,
        [project.latest_asset_id]
      )
    : { rows: [] };

  const asset = assetRes.rows[0] ?? null;

  const jobsRes = asset
    ? await query(
        `SELECT id, video_asset_id, bullmq_job_id, job_type, status, progress_pct,
                attempts, error_message, started_at, finished_at, created_at
         FROM video_jobs
         WHERE video_asset_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [(asset as { id: string }).id]
      )
    : { rows: [] };

  return NextResponse.json({
    ok: true,
    project,
    asset,
    jobs: jobsRes.rows,
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireApiStudioAccess();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return NextResponse.json({ error: "Invalid projectId" }, { status: 400 });
  }

  const projRes = await query<{ owner_id: string; course_id: string | null }>(
    `SELECT owner_id, course_id FROM video_projects WHERE id = $1`,
    [projectId]
  );
  const project = projRes.rows[0];
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (project.owner_id !== user.id && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const effectiveCourseId =
    parsed.data.courseId !== undefined ? parsed.data.courseId : project.course_id;
  if (effectiveCourseId && !(await canManageCourse(user, effectiveCourseId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (parsed.data.lessonId) {
    if (effectiveCourseId) {
      if (!(await lessonBelongsToCourse(parsed.data.lessonId, effectiveCourseId))) {
        return NextResponse.json({ error: "Lesson does not belong to course" }, { status: 403 });
      }
    } else {
      const lessonCourseId = await getCourseIdForLesson(parsed.data.lessonId);
      if (!lessonCourseId || !(await canManageCourse(user, lessonCourseId))) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }

  await query(
    `UPDATE video_projects
     SET title = COALESCE($2, title),
         course_id = CASE WHEN $3 THEN $4 ELSE course_id END,
         lesson_id = CASE WHEN $5 THEN $6 ELSE lesson_id END,
         edl_json = COALESCE($7, edl_json)
     WHERE id = $1`,
    [
      projectId,
      parsed.data.title ?? null,
      parsed.data.courseId !== undefined,
      parsed.data.courseId ?? null,
      parsed.data.lessonId !== undefined,
      parsed.data.lessonId ?? null,
      parsed.data.edlJson ? JSON.stringify(parsed.data.edlJson) : null,
    ]
  );

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: "studio",
    action: "video_project.edl_saved",
    resourceType: "video_project",
    resourceId: projectId,
  }).catch(() => undefined);

  return NextResponse.json({ ok: true });
}
