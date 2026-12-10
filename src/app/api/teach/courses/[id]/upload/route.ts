import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { canManageCourse, lessonBelongsToCourse } from "@/lib/permissions";
import { putObject } from "@/lib/storage";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { getVideoQueue } from "@/lib/queues";

const uuidSchema = z.string().uuid();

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

  const form = await req.formData();
  const file = form.get("file");
  const rawLessonId = form.get("lessonId");
  const lessonId = typeof rawLessonId === "string" ? rawLessonId.trim() : "";
  const titleEs = String(form.get("titleEs") || "");
  const titleEn = String(form.get("titleEn") || "");
  const uploadKind = String(form.get("kind") || "");
  const captionTrack = String(form.get("captionTrack") || "es");

  if (!(file instanceof File) || !lessonId) {
    return NextResponse.json({ error: "File and lessonId are required" }, { status: 400 });
  }
  if (!uuidSchema.safeParse(lessonId).success) {
    return NextResponse.json({ error: "Invalid lessonId" }, { status: 400 });
  }

  if (!(await lessonBelongsToCourse(lessonId, courseId))) {
    return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const isVtt =
    uploadKind === "vtt" ||
    file.name.toLowerCase().endsWith(".vtt") ||
    file.type === "text/vtt";

  if (isVtt) {
    if (captionTrack !== "es" && captionTrack !== "en" && captionTrack !== "descriptions") {
      return NextResponse.json({ error: "Invalid captionTrack" }, { status: 400 });
    }
    const lessonRes = await query<{ video_asset_id: string | null }>(
      `SELECT video_asset_id FROM lessons WHERE id = $1 LIMIT 1`,
      [lessonId]
    );
    const videoAssetId = lessonRes.rows[0]?.video_asset_id;
    if (!videoAssetId) {
      return NextResponse.json(
        { error: "Attach or upload a video to this lesson before uploading .vtt captions" },
        { status: 400 }
      );
    }

    const vttKey = `media/videos/${videoAssetId}/captions_${captionTrack}.vtt`;
    await putObject(vttKey, bytes, "text/vtt; charset=utf-8");

    const column =
      captionTrack === "en"
        ? "vtt_en_key"
        : captionTrack === "descriptions"
        ? "audio_desc_vtt_key"
        : "vtt_es_key";
    await query(`UPDATE video_assets SET ${column} = $2 WHERE id = $1`, [
      videoAssetId,
      vttKey,
    ]);

    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "video.captions_uploaded",
      resourceType: "video_asset",
      resourceId: videoAssetId,
      afterState: { captionTrack, vttKey, lessonId },
    }).catch(() => undefined);

    return NextResponse.json(
      { ok: true, kind: "vtt", captionTrack, vttKey, videoAssetId, lessonId },
      { status: 201 }
    );
  }

  // Storage quota check against users.storage_quota_bytes (0 bytes = deny all uploads)
  if (user.storageQuotaBytes >= 0) {
    const usageRes = await query<{ used_bytes: string }>(
      `SELECT COALESCE((SELECT SUM(total_size_bytes) FROM video_assets WHERE owner_id = $1), 0)::text AS used_bytes`,
      [user.id]
    );
    const usedBytes = Number(usageRes.rows[0]?.used_bytes ?? "0");
    if (user.storageQuotaBytes === 0 || usedBytes + bytes.byteLength > user.storageQuotaBytes) {
      return NextResponse.json({ error: "Storage quota exceeded" }, { status: 403 });
    }
  }

  const lowerName = file.name.toLowerCase();
  const hasVideoExt =
    lowerName.endsWith(".mp4") ||
    lowerName.endsWith(".webm") ||
    lowerName.endsWith(".mov") ||
    lowerName.endsWith(".m4v");
  const isVideo =
    file.type.startsWith("video/") ||
    ((!file.type || file.type === "application/octet-stream") && hasVideoExt);

  if (isVideo) {
    const resolvedVideoMime =
      file.type && file.type !== "application/octet-stream"
        ? file.type
        : lowerName.endsWith(".webm")
        ? "video/webm"
        : lowerName.endsWith(".mov")
        ? "video/quicktime"
        : "video/mp4";
    const key = `media/uploads/${courseId}/${Date.now()}-${safeName}`;
    const stored = await putObject(key, bytes, resolvedVideoMime);
    const assetRes = await query<{ id: string }>(
      `INSERT INTO video_assets (
         owner_id, storage_driver, source_provider, raw_object_key, mp4_fallback_key, total_size_bytes, status
       ) VALUES ($1, $2, 'upload', $3, $3, $4, 'ready') RETURNING id`,
      [user.id, stored.driver, stored.key, stored.sizeBytes]
    );
    const videoAssetId = assetRes.rows[0].id;
    await query(`UPDATE lessons SET video_asset_id = $2, lesson_type = 'video' WHERE id = $1`, [
      lessonId,
      videoAssetId,
    ]);

    const jobRes = await query<{ id: string }>(
      `INSERT INTO video_jobs (video_asset_id, job_type, status)
       VALUES ($1, 'transcode_hls', 'queued')
       RETURNING id`,
      [videoAssetId]
    );
    const videoJobId = jobRes.rows[0]?.id;

    try {
      const queuedJob = await getVideoQueue().add("transcode-hls", {
        videoAssetId,
        videoJobId,
      });
      if (videoJobId && queuedJob?.id) {
        await query(`UPDATE video_jobs SET bullmq_job_id = $2 WHERE id = $1`, [
          videoJobId,
          String(queuedJob.id),
        ]);
      }
    } catch {
      // Non-fatal if Redis queue is temporarily unavailable
    }

    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "teach",
      action: "video.uploaded",
      resourceType: "video_asset",
      resourceId: videoAssetId,
      afterState: { lessonId, sizeBytes: stored.sizeBytes, videoJobId },
    }).catch(() => undefined);

    return NextResponse.json(
      {
        ok: true,
        kind: "video",
        videoAssetId,
        videoJobId,
        lessonId,
        aiSuggestionsAvailable: true,
      },
      { status: 201 }
    );
  }

  const key = `resources/uploads/${courseId}/${Date.now()}-${safeName}`;
  const stored = await putObject(key, bytes, file.type || "application/octet-stream");
  const res = await query<{ id: string }>(
    `INSERT INTO lesson_resources (
       lesson_id, title_es, title_en, storage_driver, source_provider, file_key, mime_type, size_bytes
     ) VALUES ($1, $2, $3, $4, 'upload', $5, $6, $7) RETURNING id`,
    [
      lessonId,
      titleEs || file.name,
      titleEn || file.name,
      stored.driver,
      stored.key,
      file.type || "application/octet-stream",
      stored.sizeBytes,
    ]
  );

  return NextResponse.json({ ok: true, kind: "resource", resourceId: res.rows[0].id }, { status: 201 });
}
