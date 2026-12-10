import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const {
  mockQuery,
  mockCookiesGet,
  mockCookiesSet,
  mockCookiesDelete,
  mockGetAuth0Session,
  mockIsAuth0Configured,
  mockGetAuth0Client,
  mockAuth0Middleware,
  mockAuth0ClientGetSession,
  mockLogAudit,
  redisStore,
  fakeRedis,
} = vi.hoisted(() => {
  const store = {
    hashes: new Map<string, Record<string, string>>(),
    strings: new Map<string, { value: string; ttl?: number }>(),
    sets: new Map<string, Set<string>>(),
  };

  const redis = {
    hgetall: vi.fn(async (key: string) => store.hashes.get(key) ?? {}),
    hset: vi.fn(async (key: string, val: Record<string, string>) => {
      store.hashes.set(key, val);
      return 1;
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key: string) => store.strings.get(key)?.value ?? null),
    set: vi.fn(async (key: string, val: string, ...args: unknown[]) => {
      if (args.includes("NX") && store.strings.has(key)) {
        return null;
      }
      const exIdx = args.indexOf("EX");
      const ttl = exIdx >= 0 ? Number(args[exIdx + 1]) : undefined;
      store.strings.set(key, { value: val, ttl });
      return "OK";
    }),
    del: vi.fn(async (...keys: string[]) => {
      for (const k of keys) {
        store.hashes.delete(k);
        store.strings.delete(k);
        store.sets.delete(k);
      }
      return keys.length;
    }),
    sadd: vi.fn(async (key: string, val: string) => {
      if (!store.sets.has(key)) store.sets.set(key, new Set());
      store.sets.get(key)!.add(val);
      return 1;
    }),
    srem: vi.fn(async (key: string, val: string) => {
      store.sets.get(key)?.delete(val);
      return 1;
    }),
    smembers: vi.fn(async (key: string) => Array.from(store.sets.get(key) ?? [])),
    publish: vi.fn(async () => 0),
    incr: vi.fn(async () => 1),
  };

  const auth0Mw = vi.fn(async () => NextResponse.next());
  const auth0GetSess = vi.fn(async () => null);

  return {
    mockQuery: vi.fn(),
    mockCookiesGet: vi.fn(),
    mockCookiesSet: vi.fn(),
    mockCookiesDelete: vi.fn(),
    mockGetAuth0Session: vi.fn(),
    mockIsAuth0Configured: vi.fn(),
    mockGetAuth0Client: vi.fn(() => ({
      middleware: auth0Mw,
      getSession: auth0GetSess,
    })),
    mockAuth0Middleware: auth0Mw,
    mockAuth0ClientGetSession: auth0GetSess,
    mockLogAudit: vi.fn(async () => undefined),
    redisStore: store,
    fakeRedis: redis,
  };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
    set: mockCookiesSet,
    delete: mockCookiesDelete,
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
  getAuth0Client: mockGetAuth0Client,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../redis", async () => {
  const actual = await vi.importActual<typeof import("../redis")>("../redis");
  return {
    ...actual,
    getCacheRedis: vi.fn(() => fakeRedis),
    getQueueRedis: vi.fn(() => fakeRedis),
    getCachedRbacUser: vi.fn(async () => null),
    setCachedRbacUser: vi.fn(async () => undefined),
    registerUserSessionIndex: vi.fn(async () => undefined),
    unregisterUserSessionIndex: vi.fn(async () => undefined),
  };
});

import {
  createSession,
  destroySession,
  getCurrentUserResolution,
  requireApiAuth,
  requireApiRole,
  requireApiStudioAccess,
  requireRole,
  requireStudioAccess,
  requireUser,
} from "../auth";
import { sha256Hex } from "../crypto";
import { resetEnvCache } from "../env";
import { middleware } from "../../middleware";

function makePgUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: "teacher@frateli.edu",
    full_name: "Teacher Frateli",
    role: "teacher",
    status: "active",
    preferred_locale: "es",
    video_editor_enabled: false,
    storage_quota_bytes: "100000",
    can_publish_courses: true,
    keyboard_shortcuts_mode: "single_key",
    time_zone: "UTC",
    ...overrides,
  };
}

describe("Tier 5: Auth guards, session TTL clamping, email_verified=false & middleware branches", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.hashes.clear();
    redisStore.strings.clear();
    redisStore.sets.clear();
    process.env = { ...envBackup };
    resetEnvCache();
    mockIsAuth0Configured.mockReturnValue(false);
    mockGetAuth0Session.mockResolvedValue(null);
    mockCookiesGet.mockReturnValue(undefined);
  });

  afterEach(() => {
    process.env = { ...envBackup };
    resetEnvCache();
  });

  it("clamps Redis sess:{tokenHash} EX TTL to remaining DB expires_at (never extends by 7 days)", async () => {
    const rawToken = "session-token-near-expiry";
    const tokenHash = sha256Hex(rawToken);
    mockCookiesGet.mockReturnValue({ value: rawToken });

    const remainingMs = 45_000;
    const expiresAt = new Date(Date.now() + remainingMs);
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ user_id: "u-expiring", expires_at: expiresAt }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [makePgUserRow({ id: "u-expiring" })],
        rowCount: 1,
      });

    const res = await getCurrentUserResolution();
    expect(res.status).toBe("ok");

    const setCall = fakeRedis.set.mock.calls.find((c) => c[0] === `sess:${tokenHash}`);
    expect(setCall).toBeDefined();
    expect(setCall?.[2]).toBe("EX");
    const cachedTtl = Number(setCall?.[3]);
    expect(cachedTtl).toBeGreaterThanOrEqual(1);
    expect(cachedTtl).toBeLessThanOrEqual(45);
  });

  it("rejects session row when DB expires_at is already <= now() and does not cache in Redis", async () => {
    const rawToken = "session-token-expired";
    mockCookiesGet.mockReturnValue({ value: rawToken });
    mockQuery.mockResolvedValueOnce({
      rows: [{ user_id: "u-expired", expires_at: new Date(Date.now() - 5_000) }],
      rowCount: 1,
    });

    const res = await getCurrentUserResolution();
    expect(res.status).toBe("anonymous");
    expect(fakeRedis.set).not.toHaveBeenCalled();
  });

  it("blocks email_verified: false in getCurrentUserResolution, requireUser, and requireApiAuth", async () => {
    mockIsAuth0Configured.mockReturnValue(true);
    mockGetAuth0Session.mockResolvedValue({
      user: { email: "Admin@Frateli.Edu", email_verified: false },
    });

    const res = await getCurrentUserResolution();
    expect(res).toEqual({
      status: "uninvited",
      email: "admin@frateli.edu",
      authSource: "auth0",
    });

    await expect(requireUser()).rejects.toThrow("NEXT_FORBIDDEN:403");
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "auth.login_failed",
        metadata: expect.objectContaining({ reason: "uninvited", email: "admin@frateli.edu" }),
      })
    );

    redisStore.strings.clear(); // clear dedupe key so next check also audits cleanly
    const apiRes = await requireApiAuth();
    expect("response" in apiRes).toBe(true);
    if ("response" in apiRes) {
      expect(apiRes.response.status).toBe(403);
      expect(await apiRes.response.json()).toEqual({
        error: "Account not authorized or invited",
        code: "uninvited",
      });
    }
  });

  it("exercises requireUser/requireRole/requireStudioAccess and requireApi* guards end-to-end", async () => {
    // 1. Anonymous -> redirect /login and API 401
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/login");
    const anonApi = await requireApiRole(["superadmin"]);
    expect("response" in anonApi && anonApi.response.status).toBe(401);

    // 2. Active teacher without video_editor_enabled
    mockCookiesGet.mockReturnValue({ value: "teacher-tok" });
    const futureExp = new Date(Date.now() + 3600_000);
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM user_sessions")) {
        return { rows: [{ user_id: "t-1", expires_at: futureExp }], rowCount: 1 };
      }
      return {
        rows: [makePgUserRow({ id: "t-1", role: "teacher", video_editor_enabled: false })],
        rowCount: 1,
      };
    });

    await expect(requireRole(["superadmin"])).rejects.toThrow("NEXT_FORBIDDEN:403");
    await expect(requireStudioAccess()).rejects.toThrow("NEXT_FORBIDDEN:403");

    const apiRoleFail = await requireApiRole(["superadmin"]);
    expect("response" in apiRoleFail && apiRoleFail.response.status).toBe(403);

    const apiStudioFail = await requireApiStudioAccess();
    expect("response" in apiStudioFail && apiStudioFail.response.status).toBe(403);
    if ("response" in apiStudioFail) {
      expect(await apiStudioFail.response.json()).toMatchObject({ code: "studio_locked" });
    }

    // 3. Suspended & invited states -> 403 with exact codes
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM user_sessions")) {
        return { rows: [{ user_id: "t-susp", expires_at: futureExp }], rowCount: 1 };
      }
      return {
        rows: [makePgUserRow({ id: "t-susp", status: "suspended" })],
        rowCount: 1,
      };
    });
    const suspApi = await requireApiAuth();
    expect("response" in suspApi && suspApi.response.status).toBe(403);
    if ("response" in suspApi) {
      expect(await suspApi.response.json()).toMatchObject({ code: "suspended" });
    }

    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM user_sessions")) {
        return { rows: [{ user_id: "t-inv", expires_at: futureExp }], rowCount: 1 };
      }
      return {
        rows: [makePgUserRow({ id: "t-inv", status: "invited" })],
        rowCount: 1,
      };
    });
    const invApi = await requireApiAuth();
    expect("response" in invApi && invApi.response.status).toBe(403);
    if ("response" in invApi) {
      expect(await invApi.response.json()).toMatchObject({ code: "invited" });
    }
  });

  it("createSession and destroySession manage DB rows, Redis cache, and HttpOnly cookies", async () => {
    process.env.APP_BASE_URL = "https://campus.frateli.edu";
    resetEnvCache();
    mockQuery.mockResolvedValue({ rows: [{ user_id: "u-1" }], rowCount: 1 });

    const token = await createSession("u-1", { ipAddress: "1.2.3.4", userAgent: "Vitest" });
    expect(token.length).toBeGreaterThan(20);
    expect(mockCookiesSet).toHaveBeenCalledWith(
      "__Host-frateli_session",
      token,
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax", path: "/" })
    );

    mockCookiesGet.mockReturnValue({ value: token });
    await destroySession();
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE user_sessions SET revoked_at = now()"),
      [sha256Hex(token)]
    );
    expect(fakeRedis.del).toHaveBeenCalledWith(`sess:${sha256Hex(token)}`);
    expect(mockCookiesDelete).toHaveBeenCalledWith("__Host-frateli_session");
  });

  it("middleware handles !isAuth0Configured() branches and preserves 3xx redirects in applyLocaleToNextResponse", async () => {
    mockIsAuth0Configured.mockReturnValue(false);

    // 1. /auth/profile & /auth/access-token -> 503
    const profRes = await middleware(new NextRequest("http://localhost:3000/auth/profile"));
    expect(profRes.status).toBe(503);
    const tokRes = await middleware(new NextRequest("http://localhost:3000/auth/access-token"));
    expect(tokRes.status).toBe(503);

    // 2. /auth/login -> 307 /login?auth0=unconfigured
    const loginRes = await middleware(new NextRequest("http://localhost:3000/auth/login"));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location")).toBe("http://localhost:3000/login?auth0=unconfigured");

    // 3. Unauthenticated /admin?lang=en -> 307 /login?returnTo=... with frateli_locale=en cookie
    const adminRedir = await middleware(new NextRequest("http://localhost:3000/admin?lang=en"));
    expect(adminRedir.status).toBe(307);
    expect(adminRedir.headers.get("location")).toContain("/login?returnTo=");
    expect(adminRedir.cookies.get("frateli_locale")?.value).toBe("en");

    // 4. Public page /catalog?lang=en -> x-frateli-locale header & cookie
    const catRes = await middleware(new NextRequest("http://localhost:3000/catalog?lang=en"));
    expect(catRes.status).toBe(200);
    expect(catRes.cookies.get("frateli_locale")?.value).toBe("en");
    expect(catRes.headers.get("x-middleware-request-x-frateli-locale")).toBe("en");

    // 5. Auth0 configured + authRes is a 3xx redirect + ?lang=en -> attaches cookie without header override error
    mockIsAuth0Configured.mockReturnValue(true);
    mockAuth0Middleware.mockResolvedValueOnce(
      NextResponse.redirect("http://localhost:3000/auth/callback")
    );
    mockAuth0ClientGetSession.mockResolvedValueOnce({ user: { email: "admin@frateli.edu" } } as never);
    const redir3xx = await middleware(new NextRequest("http://localhost:3000/catalog?lang=en"));
    expect(redir3xx.status).toBe(307);
    expect(redir3xx.cookies.get("frateli_locale")?.value).toBe("en");
  });
});
