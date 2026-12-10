import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCacheRedis, getQueueRedis } from "@/lib/redis";
import { getActiveStorageDriver } from "@/lib/storage";
import { isAiConfigured } from "@/lib/ai";
import { isGoogleOAuthConfigured } from "@/lib/google";
import { isAuth0Configured } from "@/lib/auth0";

export async function GET() {
  let dbOk = false;
  let redisQueueOk = false;
  let redisCacheOk = false;
  let smtpCircuitOpen = false;

  try {
    await query("SELECT 1");
    dbOk = true;
  } catch {
    dbOk = false;
  }

  try {
    const queueRedis = getQueueRedis();
    if (queueRedis.status === "wait") {
      await queueRedis.connect();
    }
    const pong = await queueRedis.ping();
    redisQueueOk = pong === "PONG";
    if (redisQueueOk) {
      smtpCircuitOpen = (await queueRedis.get("smtp:circuit:open")) === "1";
    }
  } catch {
    redisQueueOk = false;
  }

  try {
    const cacheRedis = getCacheRedis();
    if (cacheRedis.status === "wait") {
      await cacheRedis.connect();
    }
    const pong = await cacheRedis.ping();
    redisCacheOk = pong === "PONG";
  } catch {
    redisCacheOk = false;
  }

  const healthy = dbOk;
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      postgres: dbOk ? "connected" : "unreachable",
      redis: redisQueueOk ? "connected" : "unreachable",
      redisQueue: redisQueueOk ? "connected" : "unreachable",
      redisCache: redisCacheOk ? "connected" : "unreachable",
      smtpCircuitOpen,
      storageDriver: getActiveStorageDriver(),
      aiConfigured: await isAiConfigured(),
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      auth0Configured: isAuth0Configured(),
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 }
  );
}
