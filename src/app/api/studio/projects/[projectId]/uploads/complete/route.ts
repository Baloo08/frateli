import { NextRequest, NextResponse } from "next/server";
import { requireApiStudioAccess } from "@/lib/auth";
import { canManageCourse, getCourseIdForLesson } from "@/lib/permissions";
import { query } from "@/lib/db";
import { putObject } from "@/lib/storage";
import { getVideoQueue } from "@/lib/queues";
import { logAudit } from "@/lib/audit";
import { z } from "zod";

const uuidSchema = z.string().uuid();

export async function POST(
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

  const projRes = await query<{
    owner_id: string;
    latest_asset_id: string | null;
    lesson_id: string | null;
    content_locale: "es" | "en";
  }>(
    `SELECT owner_id, latest_asset_id, lesson_id, content_locale FROM video_projects WHERE id = $1`,
    [projectId]
  );
  const project = projRes.rows[0];
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (project.owner_id !== user.id && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const contentType = req.headers.get("content-type") || "";
  let assetId = project.latest_asset_id || "";
  let lessonId = project.lesson_id;
  let edl: { trimStartSec?: number; trimEndSec?: number | null } = {};
  let vttText = "";
  let durationSec = 0;
  let presignedSizeBytes: number | null = null;

  let uploadedFile: File | null = null;
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (file instanceof File) uploadedFile = file;
    const formAssetId = form.get("assetId");
    if (typeof formAssetId === "string" && formAssetId.trim()) {
      assetId = formAssetId.trim();
    }
    const formLessonId = form.get("lessonId");
    if (typeof formLessonId === "string" && formLessonId.trim()) {
      lessonId = formLessonId.trim();
    }
    const formVtt = form.get("vttText");
    if (typeof formVtt === "string") vttText = formVtt;
    durationSec = Number(form.get("durationSec") || "0");
    const edlRaw = form.get("edlJson");
    if (typeof edlRaw === "string") {
      try {
        const parsedEdl = JSON.parse(edlRaw);
        edl = parsedEdl && typeof parsedEdl === "object" ? parsedEdl : {};
      } catch {
        edl = {};
      }
    }
  } else {
    const rawBody = await req.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === "object" ? (rawBody as Record<string, unknown>) : {};
    if (body.assetId !== undefined && body.assetId !== null) {
      if (typeof body.assetId !== "string") {
        return NextResponse.json({ error: "Invalid assetId" }, { status: 400 });
      }
      if (body.assetId.trim()) assetId = body.assetId.trim();
    }
    if (body.lessonId !== undefined && body.lessonId !== null) {
      if (typeof body.lessonId !== "string") {
        return NextResponse.json({ error: "Invalid lessonId" }, { status: 400 });
      }
      if (body.lessonId.trim()) lessonId = body.lessonId.trim();
    }
    if (body.edl && typeof body.edl === "object") {
      edl = body.edl as { trimStartSec?: number; trimEndSec?: number | null };
    }
    if (typeof body.vttText === "string") vttText = body.vttText;
    if (body.durationSec !== undefined && body.durationSec !== null) {
      durationSec = Number(body.durationSec);
    }
    const rawSize = body.totalSizeBytes ?? body.fileSizeBytes ?? body.sizeBytes;
    if (rawSize !== undefined && rawSize !== null) {
      const parsedSize = Number(rawSize);
      if (Number.isFinite(parsedSize) && parsedSize >= 0) {
        presignedSizeBytes = Math.round(parsedSize);
      }
    }
  }

  if (!assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }
  if (!uuidSchema.safeParse(assetId).success) {
    return NextResponse.json({ error: "Invalid assetId" }, { status: 400 });
  }
  if (lessonId && !uuidSchema.safeParse(lessonId).success) {
    return NextResponse.json({ error: "Invalid lessonId" }, { status: 400 });
  }

  const assetRes = await query<{ id: string }>(
    `SELECT id FROM video_assets
     WHERE id = $1 AND project_id = $2 AND ($3 = 'superadmin' OR owner_id = $4)
     LIMIT 1`,
    [assetId, projectId, user.role, user.id]
  );
  if (!assetRes.rowCount) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (lessonId) {
    const lessonCourseId = await getCourseIdForLesson(lessonId);
    if (!lessonCourseId) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
    if (!(await canManageCourse(user, lessonCourseId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const safeDurationSec = Number.isFinite(durationSec) ? Math.max(0, Math.round(durationSec)) : 0;

  if (uploadedFile) {
    const bytes = Buffer.from(await uploadedFile.arrayBuffer());
    if (user.storageQuotaBytes >= 0) {
      const usageRes = await query<{ used_bytes: string }>(
        `SELECT COALESCE(SUM(total_size_bytes), 0)::text AS used_bytes
         FROM video_assets
         WHERE owner_id = $1 AND id <> $2`,
        [user.id, assetId]
      );
      const usedBytes = Number(usageRes.rows[0]?.used_bytes ?? "0");
      if (user.storageQuotaBytes === 0 || usedBytes + bytes.byteLength > user.storageQuotaBytes) {
        return NextResponse.json({ error: "Storage quota exceeded" }, { status: 403 });
      }
    }
    const stored = await putObject(
      `raw/${projectId}/${assetId}.webm`,
      bytes,
      uploadedFile.type || "video/webm"
    );
    await query(
      `UPDATE video_assets
       SET storage_driver = $8, raw_object_key = $2, mp4_fallback_key = $2, total_size_bytes = $3, duration_sec = $4, status = 'ready'
       WHERE id = $1 AND project_id = $5 AND ($6 = 'superadmin' OR owner_id = $7)`,
      [assetId, stored.key, stored.sizeBytes, safeDurationSec, projectId, user.role, user.id, stored.driver]
    );
  } else {
    if (user.storageQuotaBytes >= 0) {
      const usageRes = await query<{ used_bytes: string }>(
        `SELECT COALESCE(SUM(total_size_bytes), 0)::text AS used_bytes
         FROM video_assets
         WHERE owner_id = $1 AND id <> $2`,
        [user.id, assetId]
      );
      const usedBytes = Number(usageRes.rows[0]?.used_bytes ?? "0");
      const exceedsQuota =
        user.storageQuotaBytes === 0 ||
        (presignedSizeBytes !== null
          ? usedBytes + presignedSizeBytes > user.storageQuotaBytes
          : usedBytes >= user.storageQuotaBytes);
      if (exceedsQuota) {
        return NextResponse.json({ error: "Storage quota exceeded" }, { status: 403 });
      }
    }
    if (presignedSizeBytes !== null || safeDurationSec > 0) {
      await query(
        `UPDATE video_assets
         SET total_size_bytes = COALESCE($2, total_size_bytes),
             duration_sec = CASE WHEN $3 > 0 THEN $3 ELSE duration_sec END,
             mp4_fallback_key = COALESCE(mp4_fallback_key, raw_object_key),
             status = 'ready'
         WHERE id = $1 AND project_id = $4 AND ($5 = 'superadmin' OR owner_id = $6)`,
        [assetId, presignedSizeBytes, safeDurationSec, projectId, user.role, user.id]
      );
    }
  }

  // Save WebVTT captions if provided
  if (vttText.trim()) {
    const vttStored = await putObject(
      `media/videos/${assetId}/captions_${project.content_locale}.vtt`,
      Buffer.from(vttText, "utf8"),
      "text/vtt; charset=utf-8"
    );
    const col = project.content_locale === "en" ? "vtt_en_key" : "vtt_es_key";
    await query(
      `UPDATE video_assets
       SET ${col} = $2
       WHERE id = $1 AND project_id = $3 AND ($4 = 'superadmin' OR owner_id = $5)`,
      [assetId, vttStored.key, projectId, user.role, user.id]
    );
  }

  await query(`UPDATE video_projects SET status = 'ready', edl_json = $2, lesson_id = $3 WHERE id = $1`, [
    projectId,
    JSON.stringify(edl),
    lessonId,
  ]);

  if (lessonId) {
    await query(
      `UPDATE lessons
       SET video_asset_id = $2, lesson_type = 'video', duration_sec = GREATEST(duration_sec, $3)
       WHERE id = $1`,
      [lessonId, assetId, safeDurationSec]
    );
  }

  // Enqueue FFmpeg worker transcode job (non-blocking if worker handles trimming/MP4 optimization)
  const jobRes = await query<{ id: string }>(
    `INSERT INTO video_jobs (video_asset_id, job_type, status) VALUES ($1, 'render_edl', 'queued') RETURNING id`,
    [assetId]
  );
  const videoJobId = jobRes.rows[0]?.id;

  try {
    const queuedJob = await getVideoQueue().add("render-edl", {
      videoAssetId: assetId,
      videoJobId,
      edl,
    });
    if (videoJobId && queuedJob?.id) {
      await query(`UPDATE video_jobs SET bullmq_job_id = $2 WHERE id = $1`, [
        videoJobId,
        String(queuedJob.id),
      ]);
    }
  } catch {
    // Raw recording is already playable via fallback key even if Redis queue is momentarily offline
  }

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: "studio",
    action: lessonId ? "video.published_to_lesson" : "video.render_requested",
    resourceType: lessonId ? "lesson" : "video_asset",
    resourceId: lessonId || assetId,
  });

  return NextResponse.json({ ok: true, assetId, lessonId, videoJobId });
}
