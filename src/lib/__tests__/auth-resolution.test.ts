import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQuery,
  mockCookiesGet,
  mockGetAuth0Session,
  mockIsAuth0Configured,
  redisStore,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockCookiesGet: vi.fn(),
  mockGetAuth0Session: vi.fn(),
  mockIsAuth0Configured: vi.fn(),
  redisStore: {
    hashes: new Map<string, Record<string, string>>(),
    strings: new Map<string, string>(),
    sets: new Map<string, Set<string>>(),
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error("NEXT_FORBIDDEN:403");
  }),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../auth0", () => ({
  getAuth0Session: mockGetAuth0Session,
  isAuth0Configured: mockIsAuth0Configured,
}));

vi.mock("../audit", () => ({
  logAudit: vi.fn(async () => undefined),
}));

vi.mock("../redis", async () => {
  const actual = await vi.importActual<typeof import("../redis")>("../redis");
  const fakeRedis = {
    hgetall: vi.fn(async (key: string) => redisStore.hashes.get(key) ?? {}),
    hset: vi.fn(async (key: string, val: Record<string, string>) => {
      redisStore.hashes.set(key, val);
      return 1;
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key: string) => redisStore.strings.get(key) ?? null),
    set: vi.fn(async (key: string, val: string, ...args: unknown[]) => {
      if (args.includes("NX") && redisStore.strings.has(key)) {
        return null;
      }
      redisStore.strings.set(key, val);
      return "OK";
    }),
    del: vi.fn(async (...keys: string[]) => {
      for (const k of keys) {
        redisStore.hashes.delete(k);
        redisStore.strings.delete(k);
        redisStore.sets.delete(k);
      }
      return keys.length;
    }),
    sadd: vi.fn(async (key: string, val: string) => {
      if (!redisStore.sets.has(key)) redisStore.sets.set(key, new Set());
      redisStore.sets.get(key)!.add(val);
      return 1;
    }),
    srem: vi.fn(async (key: string, val: string) => {
      redisStore.sets.get(key)?.delete(val);
      return 1;
    }),
    smembers: vi.fn(async (key: string) => Array.from(redisStore.sets.get(key) ?? [])),
    publish: vi.fn(async () => 0),
    incr: vi.fn(async () => 1),
  };

  return {
    ...actual,
    getQueueRedis: vi.fn(() => fakeRedis),
    getCacheRedis: vi.fn(() => fakeRedis),
    getCachedRbacUser: vi.fn(async (userId: string) => {
      const raw = redisStore.hashes.get(`rbac:user:${userId}`);
      if (!raw || !raw.id) return null;
      return {
        id: raw.id,
        email: raw.email,
        fullName: raw.fullName,
        role: raw.role as "superadmin" | "teacher" | "student",
        status: raw.status as "active" | "invited" | "suspended",
        preferredLocale: raw.preferredLocale === "en" ? ("en" as const) : ("es" as const),
        videoEditorEnabled: raw.videoEditorEnabled === "1",
        storageQuotaBytes: Number(raw.storageQuotaBytes ?? "0"),
      };
    }),
    setCachedRbacUser: vi.fn(async (user) => {
      redisStore.hashes.set(`rbac:user:${user.id}`, {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        preferredLocale: user.preferredLocale,
        videoEditorEnabled: user.videoEditorEnabled ? "1" : "0",
        storageQuotaBytes: String(user.storageQuotaBytes),
      });
    }),
    registerUserSessionIndex: vi.fn(async (userId: string, tokenHash: string) => {
      const key = `user_sess:${userId}`;
      if (!redisStore.sets.has(key)) redisStore.sets.set(key, new Set());
      redisStore.sets.get(key)!.add(tokenHash);
    }),
    unregisterUserSessionIndex: vi.fn(async (userId: string, tokenHash: string) => {
      redisStore.sets.get(`user_sess:${userId}`)?.delete(tokenHash);
    }),
    revokeAllUserSessionCaches: vi.fn(async (userId: string) => {
      const indexKey = `user_sess:${userId}`;
      const tokenHashes = Array.from(redisStore.sets.get(indexKey) ?? []);
      for (const h of tokenHashes) {
        redisStore.strings.delete(`sess:${h}`);
      }
      redisStore.sets.delete(indexKey);
      redisStore.hashes.delete(`rbac:user:${userId}`);
    }),
    invalidateUserRbacCache: vi.fn(async (userId: string) => {
      redisStore.hashes.delete(`rbac:user:${userId}`);
    }),
    checkRateLimit: vi.fn(async () => true),
  };
});

import {
  getCurrentUser,
  getCurrentUserResolution,
  getSessionCookieName,
  resolveUserByEmail,
} from "../auth";
import { invalidateUserRbacCache } from "../redis";
import { getAppBaseUrl, normalizeAuth0Domain, resetEnvCache } from "../env";

function makePgUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: "admin@frateli.edu",
    full_name: "Superadmin Frateli",
    role: "superadmin",
    status: "active",
    preferred_locale: "es",
    video_editor_enabled: true,
    storage_quota_bytes: "10737418240",
    can_publish_courses: null,
    ...overrides,
  };
}

describe("auth resolution, PG email lookup, Redis RBAC cache & env normalization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.hashes.clear();
    redisStore.strings.clear();
    redisStore.sets.clear();
    mockIsAuth0Configured.mockReturnValue(false);
    mockGetAuth0Session.mockResolvedValue(null);
    mockCookiesGet.mockReturnValue(undefined);
    resetEnvCache();
  });

  it("normalizes AUTH0_DOMAIN and rejects invalid hostnames", () => {
    expect(normalizeAuth0Domain("https://Frateli-Campus.us.auth0.com/")).toBe(
      "frateli-campus.us.auth0.com"
    );
    expect(normalizeAuth0Domain("tenant.auth0.com")).toBe("tenant.auth0.com");
    expect(() => normalizeAuth0Domain("tenant.auth0.com/callback")).toThrow();
    expect(() => normalizeAuth0Domain("not a domain")).toThrow();
  });

  it("uses APP_BASE_URL for getAppBaseUrl and __Host-frateli_session HTTPS detection", () => {
    const prevAppBase = process.env.APP_BASE_URL;
    process.env.APP_BASE_URL = "https://frateli-frateli-web.qvtdko.easypanel.host/";
    resetEnvCache();
    expect(getAppBaseUrl()).toBe("https://frateli-frateli-web.qvtdko.easypanel.host");
    expect(getSessionCookieName()).toBe("__Host-frateli_session");
    if (prevAppBase === undefined) {
      delete process.env.APP_BASE_URL;
    } else {
      process.env.APP_BASE_URL = prevAppBase;
    }
    resetEnvCache();
  });

  it("resolveUserByEmail matches CITEXT email case-insensitively and returns ok for active user", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "11111111-1111-4111-8111-111111111111" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [makePgUserRow()], rowCount: 1 });

    const res = await resolveUserByEmail("Admin@Frateli.Edu");
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.user.email).toBe("admin@frateli.edu");
      expect(res.user.role).toBe("superadmin");
    }
    expect(mockQuery.mock.calls[0]?.[1]).toEqual(["admin@frateli.edu"]);
  });

  it("resolveUserByEmail returns uninvited for unknown email and NEVER issues INSERT", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const res = await resolveUserByEmail("unknown@evil.com");
    expect(res).toEqual({ status: "uninvited", email: "unknown@evil.com" });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const allSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n");
    expect(allSql.toUpperCase()).not.toContain("INSERT");
  });

  it("resolveUserByEmail blocks suspended and invited users with exact status", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "22222222-2222-4222-8222-222222222222" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: "22222222-2222-4222-8222-222222222222",
            email: "suspended@frateli.edu",
            role: "teacher",
            status: "suspended",
            video_editor_enabled: false,
          }),
        ],
        rowCount: 1,
      });

    const suspendedRes = await resolveUserByEmail("suspended@frateli.edu");
    expect(suspendedRes.status).toBe("suspended");

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "33333333-3333-4333-8333-333333333333" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: "33333333-3333-4333-8333-333333333333",
            email: "invited@frateli.edu",
            role: "teacher",
            status: "invited",
            video_editor_enabled: false,
          }),
        ],
        rowCount: 1,
      });

    const invitedRes = await resolveUserByEmail("invited@frateli.edu");
    expect(invitedRes.status).toBe("invited");
  });

  it("getCurrentUser returns SessionUser for active Auth0 session and null for suspended/invited/uninvited", async () => {
    mockIsAuth0Configured.mockReturnValue(true);

    // Active Auth0 user
    mockGetAuth0Session.mockResolvedValueOnce({
      user: { email: "docente@frateli.edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "t-1" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: "t-1",
            email: "docente@frateli.edu",
            role: "teacher",
            status: "active",
            video_editor_enabled: false,
          }),
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // throttled last_login_at

    const activeUser = await getCurrentUser();
    expect(activeUser?.role).toBe("teacher");

    // Suspended Auth0 user -> getCurrentUser() returns null, resolution returns suspended
    mockGetAuth0Session.mockResolvedValueOnce({
      user: { email: "suspended@frateli.edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "t-2" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: "t-2",
            email: "suspended@frateli.edu",
            role: "teacher",
            status: "suspended",
          }),
        ],
        rowCount: 1,
      });
    expect(await getCurrentUser()).toBeNull();

    // Uninvited Auth0 user -> resolution returns uninvited
    mockGetAuth0Session.mockResolvedValueOnce({
      user: { email: "stranger@example.com", email_verified: true },
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const res = await getCurrentUserResolution();
    expect(res.status).toBe("uninvited");
  });

  it("falls back to frateli_session cookie when Auth0 session is absent", async () => {
    mockIsAuth0Configured.mockReturnValue(false);
    mockCookiesGet.mockReturnValue({ value: "raw-session-token-123" });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: "u-cookie" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: "u-cookie",
            email: "estudiante@frateli.edu",
            role: "student",
            video_editor_enabled: false,
          }),
        ],
        rowCount: 1,
      });

    const user = await getCurrentUser();
    expect(user?.id).toBe("u-cookie");
    expect(user?.role).toBe("student");
  });

  it("uses Redis rbac:user:{id} cache on hit and sees updated privileges after invalidateUserRbacCache", async () => {
    const uid = "44444444-4444-4444-8444-444444444444";
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: uid }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: uid,
            email: "docente@frateli.edu",
            role: "teacher",
            status: "active",
            video_editor_enabled: true,
          }),
        ],
        rowCount: 1,
      });

    const first = await resolveUserByEmail("docente@frateli.edu");
    expect(first.status === "ok" && first.user.videoEditorEnabled).toBe(true);
    expect(mockQuery).toHaveBeenCalledTimes(2);

    // Second call hits Redis hash rbac:user:{id}, so only 1 SQL (id lookup) runs
    mockQuery.mockResolvedValueOnce({ rows: [{ id: uid }], rowCount: 1 });
    const second = await resolveUserByEmail("docente@frateli.edu");
    expect(second.status === "ok" && second.user.videoEditorEnabled).toBe(true);
    expect(mockQuery).toHaveBeenCalledTimes(3);

    // Invalidate RBAC cache -> next call reads updated DB state (video_editor_enabled = false)
    await invalidateUserRbacCache(uid);
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: uid }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makePgUserRow({
            id: uid,
            email: "docente@frateli.edu",
            role: "teacher",
            status: "active",
            video_editor_enabled: false,
          }),
        ],
        rowCount: 1,
      });

    const third = await resolveUserByEmail("docente@frateli.edu");
    expect(third.status === "ok" && third.user.videoEditorEnabled).toBe(false);
  });
});
