import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { getVideoQueue } from "@/lib/queues";

const videoJobActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("retry"),
    jobId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("cancel"),
    jobId: z.string().uuid(),
  }),
]);

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const res = await query(
    `SELECT vj.id, vj.video_asset_id, vj.bullmq_job_id, vj.job_type, vj.status,
            vj.progress_pct, vj.attempts, vj.error_message, vj.started_at, vj.finished_at,
            vj.created_at, vp.title AS project_title, u.email AS owner_email
     FROM video_jobs vj
     JOIN video_assets va ON va.id = vj.video_asset_id
     LEFT JOIN video_projects vp ON vp.id = va.project_id
     LEFT JOIN users u ON u.id = va.owner_id
     ORDER BY vj.created_at DESC
     LIMIT 100`
  );

  return NextResponse.json({ ok: true, jobs: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = videoJobActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid video job action" }, { status: 400 });
  }

  const d = parsed.data;

  if (d.action === "retry") {
    const jobRes = await query<{
      id: string;
      video_asset_id: string;
      job_type: string;
      edl_json: Record<string, unknown> | null;
    }>(
      `SELECT vj.id, vj.video_asset_id, vj.job_type, vp.edl_json
       FROM video_jobs vj
       JOIN video_assets va ON va.id = vj.video_asset_id
       LEFT JOIN video_projects vp ON vp.id = va.project_id
       WHERE vj.id = $1
       LIMIT 1`,
      [d.jobId]
    );
    const jobRow = jobRes.rows[0];
    if (!jobRow) {
      return NextResponse.json({ error: "Video job not found" }, { status: 404 });
    }

    await query(
      `UPDATE video_jobs
       SET status = 'queued', progress_pct = 0, error_message = NULL, finished_at = NULL
       WHERE id = $1`,
      [d.jobId]
    );

    let bullmqJobId: string | null = null;
    try {
      const enqueued = await getVideoQueue().add(
        jobRow.job_type === "transcode_hls" ? "transcode-hls" : "render-edl",
        {
          videoAssetId: jobRow.video_asset_id,
          videoJobId: jobRow.id,
          edl: jobRow.edl_json ?? {},
        }
      );
      bullmqJobId = enqueued.id ? String(enqueued.id) : null;
      if (bullmqJobId) {
        await query(`UPDATE video_jobs SET bullmq_job_id = $2 WHERE id = $1`, [
          d.jobId,
          bullmqJobId,
        ]);
      }
    } catch {
      // Queue connection failure leaves row queued for manual/worker pickup
    }

    await logAudit({
      actorId: admin.id,
      actorRole: admin.role,
      portalContext: "admin",
      action: "video_job.retried",
      resourceType: "video_job",
      resourceId: d.jobId,
      afterState: { bullmqJobId },
    });

    return NextResponse.json({ ok: true, bullmqJobId });
  }

  // action === "cancel"
  const cancelRes = await query<{ id: string; bullmq_job_id: string | null }>(
    `UPDATE video_jobs
     SET status = 'failed',
         error_message = 'Canceled by superadmin',
         finished_at = now()
     WHERE id = $1 AND status IN ('queued', 'active')
     RETURNING id, bullmq_job_id`,
    [d.jobId]
  );

  const canceled = cancelRes.rows[0];
  if (!canceled) {
    return NextResponse.json(
      { error: "Video job not found or already completed/failed" },
      { status: 404 }
    );
  }

  if (canceled.bullmq_job_id) {
    try {
      const qJob = await getVideoQueue().getJob(canceled.bullmq_job_id);
      if (qJob) {
        await qJob.remove().catch(() => undefined);
      }
    } catch {
      // Ignore BullMQ removal errors
    }
  }

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "video_job.canceled",
    resourceType: "video_job",
    resourceId: d.jobId,
  });

  return NextResponse.json({ ok: true });
}
