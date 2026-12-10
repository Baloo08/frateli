import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const redisUrlRaw = process.env.REDIS_QUEUE_URL || process.env.REDIS_URL || "redis://127.0.0.1:6379";
const tmpDir = process.env.FFMPEG_TMP_DIR || "/tmp/frateli-transcode";
const heartbeatPath = path.join(tmpDir, "worker-heartbeat.txt");

function checkHeartbeat(): boolean {
  try {
    if (!fs.existsSync(heartbeatPath)) {
      return true;
    }
    const raw = fs.readFileSync(heartbeatPath, "utf8").trim();
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < 180_000;
  } catch {
    return false;
  }
}

if (!checkHeartbeat()) {
  console.error("[worker-healthcheck] Stale worker heartbeat");
  process.exit(1);
}

const parsed = new URL(redisUrlRaw);
const socket = net.connect(Number(parsed.port || 6379), parsed.hostname);
socket.setTimeout(3000);
socket.on("connect", () => {
  socket.end();
  process.exit(0);
});
socket.on("timeout", () => {
  socket.destroy();
  process.exit(1);
});
socket.on("error", () => {
  process.exit(1);
});
