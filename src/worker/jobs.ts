import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { query } from "../lib/db";
import { getEnv } from "../lib/env";
import { getObjectBuffer, putObject } from "../lib/storage";
import { downloadGoogleDriveFile } from "../lib/google";

const execFileAsync = promisify(execFile);

export interface EdlJson {
  trimStartSec?: number;
  trimEndSec?: number | null;
  tracks?: {
    videoClips?: Array<{ startSec?: number; endSec?: number | null }>;
  };
}

function runFfmpeg(args: string[]) {
  if (process.platform !== "win32") {
    return execFileAsync("nice", ["-n", "15", "ffmpeg", ...args]);
  }
  return execFileAsync("ffmpeg", args);
}

export async function writeWorkerHeartbeat(): Promise<void> {
  try {
    const tmpRoot = getEnv().FFMPEG_TMP_DIR;
    await fs.mkdir(tmpRoot, { recursive: true });
    await fs.writeFile(path.join(tmpRoot, "worker-heartbeat.txt"), String(Date.now()), "utf8");
  } catch {
    // Non-fatal
  }
}

export async function updateVideoJobScoped(
  videoAssetId: string,
  videoJobId: string | undefined,
  sqlWithId: string,
  sqlFallback: string,
  extraParams: unknown[] = []
) {
  if (videoJobId) {
    await query(sqlWithId, [videoJobId, ...extraParams]);
  } else {
    await query(sqlFallback, [videoAssetId, ...extraParams]);
  }
}

export async function processVideoJob(
  videoAssetId: string,
  edl?: EdlJson,
  videoJobId?: string
) {
  const env = getEnv();
  const assetRes = await query<{
    id: string;
    project_id: string | null;
    storage_driver: "local" | "s3";
    raw_object_key: string | null;
  }>(
    `SELECT id, project_id, storage_driver, raw_object_key FROM video_assets WHERE id = $1`,
    [videoAssetId]
  );

  const asset = assetRes.rows[0];
  if (!asset || !asset.raw_object_key) {
    throw new Error(`Video asset ${videoAssetId} has no raw_object_key`);
  }

  await query(`UPDATE video_assets SET status = 'processing' WHERE id = $1`, [videoAssetId]);
  await updateVideoJobScoped(
    videoAssetId,
    videoJobId,
    `UPDATE video_jobs SET status = 'active', started_at = now(), progress_pct = 10, attempts = attempts + 1 WHERE id = $1`,
    `UPDATE video_jobs SET status = 'active', started_at = now(), progress_pct = 10, attempts = attempts + 1 WHERE video_asset_id = $1 AND status IN ('queued', 'active')`
  );

  const tmpDir = path.join(env.FFMPEG_TMP_DIR, videoAssetId);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const rawBuf = await getObjectBuffer(asset.raw_object_key, asset.storage_driver);
    const inputPath = path.join(tmpDir, "input.webm");
    const outputMp4Path = path.join(tmpDir, "output.mp4");
    const thumbPath = path.join(tmpDir, "thumb.jpg");
    await fs.writeFile(inputPath, rawBuf);

    const firstClip = edl?.tracks?.videoClips?.[0];
    const trimStartSec =
      typeof edl?.trimStartSec === "number"
        ? edl.trimStartSec
        : typeof firstClip?.startSec === "number"
        ? firstClip.startSec
        : undefined;
    const trimEndSec =
      typeof edl?.trimEndSec === "number"
        ? edl.trimEndSec
        : typeof firstClip?.endSec === "number"
        ? firstClip.endSec
        : undefined;

    let transcoded = false;
    try {
      const ffArgs: string[] = ["-y"];
      if (trimStartSec !== undefined && trimStartSec > 0) {
        ffArgs.push("-ss", String(trimStartSec));
      }
      if (trimEndSec !== undefined && trimEndSec > (trimStartSec ?? 0)) {
        ffArgs.push("-to", String(trimEndSec));
      }
      ffArgs.push(
        "-i",
        inputPath,
        "-threads",
        String(env.FFMPEG_THREADS),
        "-vf",
        "scale='min(1920,iw)':-2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        outputMp4Path
      );

      await runFfmpeg(ffArgs);
      await runFfmpeg([
        "-y",
        "-ss",
        "00:00:01",
        "-i",
        outputMp4Path,
        "-vframes",
        "1",
        "-q:v",
        "3",
        thumbPath,
      ]).catch(() => undefined);

      transcoded = true;
    } catch (ffErr) {
      console.warn("[worker] ffmpeg unavailable or failed, storing raw playable fallback:", ffErr);
    }

    let outputDriver: "local" | "s3" = asset.storage_driver;
    let mp4Key = asset.raw_object_key;
    let totalSize = rawBuf.byteLength;
    let thumbKey: string | null = null;
    let hlsMasterKey: string | null = null;

    if (transcoded) {
      const outBuf = await fs.readFile(outputMp4Path);
      const uploaded = await putObject(`media/videos/${videoAssetId}/final.mp4`, outBuf, "video/mp4");
      outputDriver = uploaded.driver;
      mp4Key = uploaded.key;
      totalSize = uploaded.sizeBytes;

      try {
        const thumbBuf = await fs.readFile(thumbPath);
        const uploadedThumb = await putObject(
          `media/videos/${videoAssetId}/thumb.jpg`,
          thumbBuf,
          "image/jpeg"
        );
        thumbKey = uploadedThumb.key;
      } catch {
        // Optional thumbnail
      }

      // HLS VOD packaging
      try {
        const hlsPlaylistPath = path.join(tmpDir, "master.m3u8");
        const hlsSegPattern = path.join(tmpDir, "seg_%03d.ts");
        await runFfmpeg([
          "-y",
          "-i",
          outputMp4Path,
          "-c",
          "copy",
          "-hls_time",
          "6",
          "-hls_playlist_type",
          "vod",
          "-hls_segment_filename",
          hlsSegPattern,
          hlsPlaylistPath,
        ]);

        const tmpEntries = await fs.readdir(tmpDir);
        for (const entry of tmpEntries) {
          if (entry.endsWith(".ts")) {
            const segBuf = await fs.readFile(path.join(tmpDir, entry));
            await putObject(`media/videos/${videoAssetId}/${entry}`, segBuf, "video/mp2t");
          }
        }
        const m3u8Buf = await fs.readFile(hlsPlaylistPath);
        const uploadedHls = await putObject(
          `media/videos/${videoAssetId}/master.m3u8`,
          m3u8Buf,
          "application/vnd.apple.mpegurl"
        );
        hlsMasterKey = uploadedHls.key;
      } catch (hlsErr) {
        console.warn("[worker] HLS packaging skipped/failed:", hlsErr);
      }
    }

    await query(
      `UPDATE video_assets
       SET storage_driver = $6,
           mp4_fallback_key = $2,
           thumbnail_key = COALESCE($3, thumbnail_key),
           hls_master_key = COALESCE($4, hls_master_key),
           total_size_bytes = $5,
           status = 'ready'
       WHERE id = $1`,
      [videoAssetId, mp4Key, thumbKey, hlsMasterKey, totalSize, outputDriver]
    );

    if (asset.project_id) {
      await query(`UPDATE video_projects SET status = 'ready', latest_asset_id = $2 WHERE id = $1`, [
        asset.project_id,
        videoAssetId,
      ]);
    }

    await updateVideoJobScoped(
      videoAssetId,
      videoJobId,
      `UPDATE video_jobs SET status = 'completed', progress_pct = 100, finished_at = now() WHERE id = $1`,
      `UPDATE video_jobs SET status = 'completed', progress_pct = 100, finished_at = now() WHERE video_asset_id = $1 AND status IN ('queued', 'active')`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await query(`UPDATE video_assets SET status = 'failed' WHERE id = $1`, [videoAssetId]);
    await updateVideoJobScoped(
      videoAssetId,
      videoJobId,
      `UPDATE video_jobs SET status = 'failed', error_message = $2, finished_at = now() WHERE id = $1`,
      `UPDATE video_jobs SET status = 'failed', error_message = $2, finished_at = now() WHERE video_asset_id = $1 AND status IN ('queued', 'active')`,
      [msg.slice(0, 1000)]
    );
    throw err;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function processDriveImportJob(data: { resourceId: string; driveFileId: string }) {
  const downloaded = await downloadGoogleDriveFile(data.driveFileId);
  const key = `resources/drive/${data.resourceId}/${downloaded.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const stored = await putObject(key, downloaded.buffer, downloaded.mimeType);

  await query(
    `UPDATE lesson_resources
     SET storage_driver = $2,
         file_key = $3,
         mime_type = $4,
         size_bytes = $5,
         external_web_url = COALESCE($6, external_web_url),
         last_synced_at = now()
     WHERE id = $1`,
    [
      data.resourceId,
      stored.driver,
      stored.key,
      downloaded.mimeType,
      stored.sizeBytes,
      downloaded.webViewLink ?? null,
    ]
  );
}
