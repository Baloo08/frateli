import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiStudioAccess } from "@/lib/auth";
import { query } from "@/lib/db";
import { getActiveStorageDriver, getPresignedPutUrl } from "@/lib/storage";

const uuidSchema = z.string().uuid();

const initSchema = z.object({
  contentType: z.string().default("video/webm"),
  fileName: z.string().default("recording.webm"),
  fileSizeBytes: z.coerce.number().int().min(0).optional(),
});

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

  const projRes = await query<{ owner_id: string }>(
    `SELECT owner_id FROM video_projects WHERE id = $1`,
    [projectId]
  );
  const project = projRes.rows[0];
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (project.owner_id !== user.id && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = initSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid init request" }, { status: 400 });
  }

  const quotaRes = await query<{ used_bytes: string }>(
    `SELECT COALESCE(SUM(total_size_bytes), 0)::text AS used_bytes FROM video_assets WHERE owner_id = $1`,
    [user.id]
  );
  const usedBytes = Number(quotaRes.rows[0]?.used_bytes ?? "0");
  if (user.storageQuotaBytes >= 0) {
    const incomingBytes = parsed.data.fileSizeBytes ?? 0;
    const exceedsQuota =
      user.storageQuotaBytes === 0 ||
      (parsed.data.fileSizeBytes !== undefined
        ? usedBytes + incomingBytes > user.storageQuotaBytes
        : usedBytes >= user.storageQuotaBytes);
    if (exceedsQuota) {
      return NextResponse.json({ error: "Storage quota exceeded" }, { status: 403 });
    }
  }

  const driver = getActiveStorageDriver();
  const assetId = crypto.randomUUID();
  const rawExt = parsed.data.fileName.split(".").pop() || "";
  const ext = rawExt.replace(/[^a-zA-Z0-9]/g, "") || "webm";
  const rawKey = `raw/${projectId}/${assetId}.${ext}`;

  await query(
    `INSERT INTO video_assets (id, project_id, owner_id, storage_driver, source_provider, raw_object_key, status)
     VALUES ($1, $2, $3, $4, 'studio', $5, 'pending')`,
    [assetId, projectId, user.id, driver, rawKey]
  );

  await query(`UPDATE video_projects SET status = 'uploading', latest_asset_id = $2 WHERE id = $1`, [
    projectId,
    assetId,
  ]);

  const presignedPutUrl = await getPresignedPutUrl(rawKey, parsed.data.contentType, 900);

  return NextResponse.json({
    ok: true,
    assetId,
    rawKey,
    uploadMode: presignedPutUrl ? "s3_presigned" : "local_multipart",
    presignedPutUrl,
  });
}
