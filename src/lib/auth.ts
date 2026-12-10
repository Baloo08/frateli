import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { query } from "./db";
import { getAppBaseUrl } from "./env";
import { randomToken, sha256Hex } from "./crypto";
import {
  getCacheRedis,
  getCachedRbacUser,
  registerUserSessionIndex,
  setCachedRbacUser,
  unregisterUserSessionIndex,
} from "./redis";
import { logAudit, type UserRole } from "./audit";
import { getAuth0Session, isAuth0Configured } from "./auth0";

export type KeyboardShortcutsMode = "single_key" | "modifier_only" | "disabled";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: "invited" | "active" | "suspended";
  preferredLocale: "es" | "en";
  videoEditorEnabled: boolean;
  storageQuotaBytes: number;
  canPublishCourses?: boolean;
  keyboardShortcutsMode?: KeyboardShortcutsMode;
  timeZone?: string;
}

export type AuthenticatedUser = SessionUser;

export type AuthResolutionResult =
  | { status: "ok"; user: SessionUser; authSource?: "auth0" | "cookie" }
  | { status: "uninvited"; email?: string; authSource?: "auth0" | "cookie" }
  | { status: "suspended"; user: SessionUser; authSource?: "auth0" | "cookie" }
  | { status: "invited"; user: SessionUser; authSource?: "auth0" | "cookie" }
  | { status: "anonymous" };

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface UserRbacRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: "invited" | "active" | "suspended";
  preferred_locale: "es" | "en";
  video_editor_enabled: boolean;
  storage_quota_bytes: string;
  can_publish_courses?: boolean | null;
  keyboard_shortcuts_mode?: string | null;
  time_zone?: string | null;
}

function normalizeShortcutsMode(val?: string | null): KeyboardShortcutsMode {
  if (val === "modifier_only" || val === "disabled") return val;
  return "single_key";
}

function mapRowToSessionUser(row: UserRbacRow): SessionUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    preferredLocale: row.preferred_locale === "en" ? "en" : "es",
    videoEditorEnabled: row.video_editor_enabled,
    storageQuotaBytes: Number(row.storage_quota_bytes),
    canPublishCourses:
      row.can_publish_courses === null || row.can_publish_courses === undefined
        ? undefined
        : Boolean(row.can_publish_courses),
    keyboardShortcutsMode: normalizeShortcutsMode(row.keyboard_shortcuts_mode),
    timeZone: row.time_zone && row.time_zone.trim() ? row.time_zone.trim() : "UTC",
  };
}

export function getSessionCookieName(): string {
  const appUrl = getAppBaseUrl();
  return appUrl.startsWith("https://") ? "__Host-frateli_session" : "frateli_session";
}

export async function createSession(
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {}
): Promise<string> {
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await query(
    `INSERT INTO user_sessions (user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, tokenHash, meta.ipAddress ?? null, meta.userAgent ?? null, expiresAt]
  );

  await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);

  try {
    const redis = getCacheRedis();
    await redis.set(`sess:${tokenHash}`, userId, "EX", SESSION_TTL_SECONDS);
    await registerUserSessionIndex(userId, tokenHash, SESSION_TTL_SECONDS);
  } catch {
    // PostgreSQL remains source of truth
  }

  const cookieStore = await cookies();
  const isHttps = getAppBaseUrl().startsWith("https://");
  cookieStore.set(getSessionCookieName(), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return token;
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const cookieName = getSessionCookieName();
  const token = cookieStore.get(cookieName)?.value;

  if (token) {
    const tokenHash = sha256Hex(token);
    const revokedRes = await query<{ user_id: string }>(
      `UPDATE user_sessions SET revoked_at = now() WHERE token_hash = $1 RETURNING user_id`,
      [tokenHash]
    );
    const userId = revokedRes.rows[0]?.user_id;
    try {
      await getCacheRedis().del(`sess:${tokenHash}`);
      if (userId) {
        await unregisterUserSessionIndex(userId, tokenHash);
      }
    } catch {
      // Ignore cache cleanup failure
    }
  }

  cookieStore.delete(cookieName);
}

export async function getUserRbacById(userId: string): Promise<SessionUser | null> {
  const cached = await getCachedRbacUser(userId);
  if (cached) {
    return cached;
  }

  const result = await query<UserRbacRow>(
    `SELECT u.id, u.email, u.full_name, u.role, u.status, u.preferred_locale,
            u.video_editor_enabled, u.storage_quota_bytes::text,
            u.keyboard_shortcuts_mode, u.time_zone,
            tp.can_publish_courses
     FROM users u
     LEFT JOIN teacher_profiles tp ON tp.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const user = mapRowToSessionUser(row);
  await setCachedRbacUser(user);
  return user;
}

export async function resolveUserByEmail(email: string): Promise<AuthResolutionResult> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return { status: "uninvited" };
  }

  const idResult = await query<{ id: string }>(
    `SELECT u.id FROM users u WHERE u.email = $1 LIMIT 1`,
    [normalized]
  );

  const foundId = idResult.rows[0]?.id;
  if (!foundId) {
    return { status: "uninvited", email: normalized };
  }

  const user = await getUserRbacById(foundId);
  if (!user) {
    return { status: "uninvited", email: normalized };
  }

  if (user.status === "suspended") {
    return { status: "suspended", user };
  }
  if (user.status === "invited") {
    return { status: "invited", user };
  }
  return { status: "ok", user };
}

export async function recordDeniedAuthAudit(opts: {
  reason: "uninvited" | "invited_not_activated" | "suspended";
  email?: string;
  user?: SessionUser;
  provider?: "auth0" | "cookie";
  dedupe?: boolean;
}): Promise<void> {
  const identifier = opts.email ?? opts.user?.email ?? opts.user?.id ?? "unknown";
  if (opts.dedupe !== false) {
    try {
      const redis = getCacheRedis();
      const key = `audit:denied:${sha256Hex(identifier.toLowerCase())}:${opts.reason}`;
      const setRes = await redis.set(key, "1", "EX", 300, "NX");
      if (setRes !== "OK") {
        return;
      }
    } catch {
      // Proceed to log if Redis is unavailable
    }
  }

  await logAudit({
    actorId: opts.user?.id ?? null,
    actorRole: opts.user?.role ?? null,
    portalContext: "system",
    action: "auth.login_failed",
    resourceType: "user_session",
    resourceId: opts.user?.id ?? identifier,
    metadata: {
      provider: opts.provider ?? "auth0",
      reason: opts.reason,
      email: opts.email ?? opts.user?.email ?? null,
    },
  }).catch(() => undefined);
}

async function touchLastLoginThrottled(userId: string): Promise<void> {
  try {
    const redis = getCacheRedis();
    const res = await redis.set(`login_ts:${userId}`, "1", "EX", 900, "NX");
    if (res !== "OK") {
      return;
    }
  } catch {
    return;
  }
  await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]).catch(
    () => undefined
  );
}

export async function getCurrentUserResolution(): Promise<AuthResolutionResult> {
  if (isAuth0Configured()) {
    const auth0Session = await getAuth0Session();
    const rawEmail =
      typeof auth0Session?.user?.email === "string" ? auth0Session.user.email : null;
    if (rawEmail) {
      if (auth0Session?.user?.email_verified === false) {
        return {
          status: "uninvited",
          email: rawEmail.trim().toLowerCase(),
          authSource: "auth0",
        };
      }
      const res = await resolveUserByEmail(rawEmail);
      if (res.status === "ok") {
        await touchLastLoginThrottled(res.user.id);
        return { status: "ok", user: res.user, authSource: "auth0" };
      }
      if (res.status === "uninvited") {
        return {
          status: "uninvited",
          email: res.email ?? rawEmail.trim().toLowerCase(),
          authSource: "auth0",
        };
      }
      if (res.status === "suspended") {
        return { status: "suspended", user: res.user, authSource: "auth0" };
      }
      if (res.status === "invited") {
        return { status: "invited", user: res.user, authSource: "auth0" };
      }
      return { status: "anonymous" };
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(getSessionCookieName())?.value;
  if (!token) {
    return { status: "anonymous" };
  }

  const tokenHash = sha256Hex(token);
  let userId: string | null = null;

  try {
    const redis = getCacheRedis();
    const cachedUserId = await redis.get(`sess:${tokenHash}`);
    if (cachedUserId) {
      userId = cachedUserId;
    }
  } catch {
    // Fallback to PostgreSQL
  }

  if (!userId) {
    const sessionRes = await query<{ user_id: string; expires_at?: Date | string | null }>(
      `SELECT user_id, expires_at
       FROM user_sessions
       WHERE token_hash = $1
         AND revoked_at IS NULL
         AND expires_at > now()
       LIMIT 1`,
      [tokenHash]
    );
    const sessionRow = sessionRes.rows[0];
    if (sessionRow) {
      let ttlSeconds = SESSION_TTL_SECONDS;
      if (sessionRow.expires_at !== undefined && sessionRow.expires_at !== null) {
        const expiresMs = new Date(sessionRow.expires_at).getTime();
        if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
          return { status: "anonymous" };
        }
        const remainingSeconds = Math.floor((expiresMs - Date.now()) / 1000);
        if (remainingSeconds <= 0) {
          return { status: "anonymous" };
        }
        ttlSeconds = Math.min(SESSION_TTL_SECONDS, Math.max(1, remainingSeconds));
      }
      userId = sessionRow.user_id;
      try {
        const redis = getCacheRedis();
        await redis.set(`sess:${tokenHash}`, userId, "EX", ttlSeconds);
        await registerUserSessionIndex(userId, tokenHash, ttlSeconds);
      } catch {
        // Non-fatal
      }
    }
  }

  if (!userId) {
    return { status: "anonymous" };
  }

  const user = await getUserRbacById(userId);
  if (!user) {
    return { status: "anonymous" };
  }

  if (user.status === "suspended") {
    return { status: "suspended", user, authSource: "cookie" };
  }
  if (user.status === "invited") {
    return { status: "invited", user, authSource: "cookie" };
  }

  return { status: "ok", user, authSource: "cookie" };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const res = await getCurrentUserResolution();
  return res.status === "ok" ? res.user : null;
}

export function hasStudioAccess(user: Pick<SessionUser, "role" | "videoEditorEnabled">): boolean {
  if (user.role === "superadmin") return true;
  if (user.role === "teacher" && user.videoEditorEnabled) return true;
  return false;
}

export function getDefaultPortalPath(role: UserRole): "/admin" | "/teach" | "/learn" {
  switch (role) {
    case "superadmin":
      return "/admin";
    case "teacher":
      return "/teach";
    case "student":
      return "/learn";
  }
}

export function sanitizeSafePath(
  raw: string | null | undefined,
  fallback = "/"
): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) return fallback;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;
  if (/^\/[^/]*@/.test(trimmed)) return fallback;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "http://frateli.local");
  } catch {
    return fallback;
  }

  if (parsed.origin !== "http://frateli.local") return fallback;
  if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
    return fallback;
  }

  const p = parsed.pathname;
  if (p === "/login" || p === "/auth" || p.startsWith("/auth/") || p.startsWith("/api/")) {
    return fallback;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function sanitizeReturnTo(
  returnTo: string | null | undefined,
  user: Pick<SessionUser, "role" | "videoEditorEnabled">
): string {
  const fallback = getDefaultPortalPath(user.role);
  const safePath = sanitizeSafePath(returnTo, "");
  if (!safePath) return fallback;

  let parsed: URL;
  try {
    parsed = new URL(safePath, "http://frateli.local");
  } catch {
    return fallback;
  }

  const p = parsed.pathname;

  if (p === "/admin" || p.startsWith("/admin/")) {
    return user.role === "superadmin" ? safePath : fallback;
  }
  if (p === "/teach" || p.startsWith("/teach/")) {
    return user.role === "superadmin" || user.role === "teacher" ? safePath : fallback;
  }
  if (p === "/studio" || p.startsWith("/studio/")) {
    return hasStudioAccess(user) ? safePath : fallback;
  }
  if (
    p === "/" ||
    p === "/catalog" ||
    p === "/learn" ||
    p.startsWith("/learn/") ||
    p === "/account" ||
    p.startsWith("/account/") ||
    p === "/verify" ||
    p.startsWith("/verify/")
  ) {
    return safePath;
  }

  return fallback;
}

export async function requireUser(): Promise<SessionUser> {
  const res = await getCurrentUserResolution();
  if (res.status === "anonymous") {
    redirect("/login");
  }
  if (res.status !== "ok") {
    const reason =
      res.status === "suspended"
        ? "suspended"
        : res.status === "invited"
        ? "invited_not_activated"
        : "uninvited";
    await recordDeniedAuthAudit({
      reason,
      email: res.status === "uninvited" ? res.email : res.user.email,
      user: res.status === "uninvited" ? undefined : res.user,
      provider: res.authSource ?? "auth0",
    });
    forbidden();
  }
  return res.user;
}

export async function requireRole(allowed: UserRole[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!allowed.includes(user.role)) {
    forbidden();
  }
  return user;
}

export async function requireStudioAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasStudioAccess(user)) {
    forbidden();
  }
  return user;
}

export async function requireApiAuth(): Promise<
  | { user: SessionUser; authSource?: "auth0" | "cookie" }
  | { response: NextResponse }
> {
  const res = await getCurrentUserResolution();
  if (res.status === "anonymous") {
    return {
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (res.status === "uninvited") {
    await recordDeniedAuthAudit({
      reason: "uninvited",
      email: res.email,
      provider: res.authSource ?? "auth0",
    });
    return {
      response: NextResponse.json(
        { error: "Account not authorized or invited", code: "uninvited" },
        { status: 403 }
      ),
    };
  }
  if (res.status === "invited") {
    await recordDeniedAuthAudit({
      reason: "invited_not_activated",
      user: res.user,
      provider: res.authSource ?? "auth0",
    });
    return {
      response: NextResponse.json(
        { error: "Account invitation pending activation", code: "invited" },
        { status: 403 }
      ),
    };
  }
  if (res.status === "suspended") {
    await recordDeniedAuthAudit({
      reason: "suspended",
      user: res.user,
      provider: res.authSource ?? "auth0",
    });
    return {
      response: NextResponse.json(
        { error: "Account suspended", code: "suspended" },
        { status: 403 }
      ),
    };
  }
  return { user: res.user, authSource: res.authSource };
}

export async function requireApiRole(
  allowed: UserRole[]
): Promise<{ user: SessionUser; authSource?: "auth0" | "cookie" } | { response: NextResponse }> {
  const auth = await requireApiAuth();
  if ("response" in auth) {
    return auth;
  }
  if (!allowed.includes(auth.user.role)) {
    return {
      response: NextResponse.json(
        { error: "Forbidden", code: "forbidden" },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export async function requireApiStudioAccess(): Promise<
  | { user: SessionUser; authSource?: "auth0" | "cookie" }
  | { response: NextResponse }
> {
  const auth = await requireApiAuth();
  if ("response" in auth) {
    return auth;
  }
  if (!hasStudioAccess(auth.user)) {
    return {
      response: NextResponse.json(
        { error: "Video Studio access not enabled", code: "studio_locked" },
        { status: 403 }
      ),
    };
  }
  return auth;
}
