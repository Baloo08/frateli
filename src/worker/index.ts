import { Worker } from "bullmq";
import { getEnv } from "../lib/env";
import { getQueueRedis } from "../lib/redis";
import { sendOutboxEmailNow, sweepEmailOutboxOnce } from "../lib/email";
import {
  type EdlJson,
  processDriveImportJob,
  processVideoJob,
  writeWorkerHeartbeat,
} from "./jobs";

async function startWorker() {
  const env = getEnv();
  const connection = getQueueRedis();

  await writeWorkerHeartbeat();

  const emailWorker = new Worker(
    "email-send",
    async (job) => {
      const { outboxId } = job.data as { outboxId: string };
      const res = await sendOutboxEmailNow(outboxId);
      if (!res.ok) {
        if (res.circuitOpen || res.deferred || res.unconfigured) {
          return;
        }
        throw new Error(res.error || "Failed to send SMTP email");
      }
    },
    {
      connection,
      concurrency: 2,
      limiter: { max: 20, duration: 60_000 },
    }
  );

  const videoWorker = new Worker(
    "video-process",
    async (job) => {
      const { videoAssetId, videoJobId, edl } = job.data as {
        videoAssetId: string;
        videoJobId?: string;
        edl?: EdlJson;
      };
      await processVideoJob(videoAssetId, edl, videoJobId);
    },
    {
      connection,
      concurrency: env.FFMPEG_CONCURRENCY,
      lockDuration: 300_000,
    }
  );

  const driveWorker = new Worker(
    "drive-import",
    async (job) => {
      const data = job.data as { resourceId: string; driveFileId: string };
      await processDriveImportJob(data);
    },
    { connection, concurrency: 2 }
  );

  // Distributed-locked reconciler for pending & stale queued email_outbox rows
  const sweepTimer = setInterval(async () => {
    await writeWorkerHeartbeat();
    try {
      await sweepEmailOutboxOnce(connection);
    } catch {
      // Ignore sweep cycle errors
    }
  }, 60_000);

  const shutdown = async () => {
    clearInterval(sweepTimer);
    await Promise.all([emailWorker.close(), videoWorker.close(), driveWorker.close()]);
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  console.log("[frateli-worker] Listening on queues: email-send, video-process, drive-import");
}

startWorker().catch((err) => {
  console.error("[frateli-worker] Fatal startup error:", err);
  process.exit(1);
});
