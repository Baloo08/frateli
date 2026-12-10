import Redis from "ioredis";
import { getRedisCacheUrl, getRedisQueueUrl } from "./env";
import type { SessionUser } from "./auth";
import type { UserRole } from "./audit";

const globalForRedis = globalThis as unknown as {
  __frateliQueueRedis?: Redis;
  __frateliCacheRedis?: Redis;
};

const RBAC_CACHE_TTL_SECONDS = 300;

export function getQueueRedis(): Redis {
  if (!globalForRedis.__frateliQueueRedis) {
    const client = new Redis(getRedisQueueUrl(), {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 5000,
    });
    client.on("error", (err) => console.warn("[redis-queue]", err.message));
    globalForRedis.__frateliQueueRedis = client;
  }
  return globalForRedis.__frateliQueueRedis;
}

export function getCacheRedis(): Redis {
  if (!globalForRedis.__frateliCacheRedis) {
    const client = new Redis(getRedisCacheUrl(), {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 3000,
    });
    client.on("error", (err) => console.warn("[redis-cache]", err.message));
    globalForRedis.__frateliCacheRedis = client;
  }
  return globalForRedis.__frateliCacheRedis;
}

export async function getCachedRbacUser(userId: string): Promise<SessionUser | null> {
  try {
    const redis = getCacheRedis();
    const raw = await redis.hgetall(`rbac:user:${userId}`);
    if (!raw || !raw.id || !raw.email || !raw.role || !raw.status) {
      return null;
    }
    const shortcutsMode =
      raw.keyboardShortcutsMode === "modifier_only" || raw.keyboardShortcutsMode === "disabled"
        ? raw.keyboardShortcutsMode
        : "single_key";
    return {
      id: raw.id,
      email: raw.email,
      fullName: raw.fullName ?? "",
      role: raw.role as UserRole,
      status: raw.status as SessionUser["status"],
      preferredLocale: raw.preferredLocale === "en" ? "en" : "es",
      videoEditorEnabled: raw.videoEditorEnabled === "1",
      storageQuotaBytes: Number(raw.storageQuotaBytes ?? "0"),
      canPublishCourses:
        raw.canPublishCourses === "1"
          ? true
          : raw.canPublishCourses === "0"
          ? false
          : undefined,
      keyboardShortcutsMode: shortcutsMode,
      timeZone: raw.timeZone && raw.timeZone.trim() ? raw.timeZone.trim() : "UTC",
    };
  } catch {
    return null;
  }
}

export async function setCachedRbacUser(user: SessionUser): Promise<void> {
  try {
    const redis = getCacheRedis();
    const key = `rbac:user:${user.id}`;
    await redis.hset(key, {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      status: user.status,
      preferredLocale: user.preferredLocale,
      videoEditorEnabled: user.videoEditorEnabled ? "1" : "0",
      storageQuotaBytes: String(user.storageQuotaBytes),
      canPublishCourses:
        user.canPublishCourses === undefined ? "" : user.canPublishCourses ? "1" : "0",
      keyboardShortcutsMode: user.keyboardShortcutsMode ?? "single_key",
      timeZone: user.timeZone ?? "UTC",
    });
    await redis.expire(key, RBAC_CACHE_TTL_SECONDS);
  } catch {
    // Non-fatal if cache Redis is temporarily unavailable
  }
}

export async function registerUserSessionIndex(
  userId: string,
  tokenHash: string,
  ttlSeconds: number
): Promise<void> {
  try {
    const redis = getCacheRedis();
    const key = `user_sess:${userId}`;
    await redis.sadd(key, tokenHash);
    await redis.expire(key, ttlSeconds);
  } catch {
    // Non-fatal
  }
}

export async function unregisterUserSessionIndex(
  userId: string,
  tokenHash: string
): Promise<void> {
  try {
    const redis = getCacheRedis();
    await redis.srem(`user_sess:${userId}`, tokenHash);
  } catch {
    // Non-fatal
  }
}

export async function revokeAllUserSessionCaches(userId: string): Promise<void> {
  try {
    const redis = getCacheRedis();
    const indexKey = `user_sess:${userId}`;
    const tokenHashes = await redis.smembers(indexKey);
    const keysToDelete = [
      ...tokenHashes.map((h) => `sess:${h}`),
      indexKey,
      `rbac:user:${userId}`,
    ];
    if (keysToDelete.length > 0) {
      await redis.del(...keysToDelete);
    }
    await redis.publish(
      `chan:user:${userId}:events`,
      JSON.stringify({ type: "rbac.revoked", userId, at: new Date().toISOString() })
    );
  } catch {
    // Non-fatal
  }
}

export async function invalidateUserRbacCache(userId: string): Promise<void> {
  try {
    const redis = getCacheRedis();
    await redis.del(`rbac:user:${userId}`);
    const payload = JSON.stringify({
      type: "rbac.updated",
      userId,
      at: new Date().toISOString(),
    });
    await redis.publish(`chan:user:${userId}:events`, payload);
    await redis.publish(`chan:user:${userId}:notif`, payload);
  } catch {
    // Non-fatal if cache Redis is temporarily unavailable
  }
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<boolean> {
  try {
    const redis = getCacheRedis();
    const count = await redis.incr(`rl:${key}`);
    if (count === 1) {
      await redis.expire(`rl:${key}`, windowSeconds);
    }
    return count <= maxRequests;
  } catch {
    return true;
  }
}
