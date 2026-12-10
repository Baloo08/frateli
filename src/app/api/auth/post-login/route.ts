import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/env";
import { getAuth0Session } from "@/lib/auth0";
import {
  recordDeniedAuthAudit,
  resolveUserByEmail,
  sanitizeReturnTo,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const baseUrl = getAppBaseUrl();
  const session = await getAuth0Session(req);
  const rawEmail =
    typeof session?.user?.email === "string" ? session.user.email : null;

  if (!rawEmail) {
    return NextResponse.redirect(new URL("/login?error=auth_required", baseUrl));
  }

  if (session?.user?.email_verified === false) {
    await recordDeniedAuthAudit({
      reason: "uninvited",
      email: rawEmail.trim().toLowerCase(),
      provider: "auth0",
      dedupe: false,
    });
    return NextResponse.redirect(new URL("/login?error=uninvited", baseUrl));
  }

  const resolution = await resolveUserByEmail(rawEmail);

  if (resolution.status === "ok") {
    const { user } = resolution;
    await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [
      user.id,
    ]).catch(() => undefined);

    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "system",
      action: "auth.login_succeeded",
      resourceType: "user_session",
      resourceId: user.id,
      ipAddress:
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
      userAgent: req.headers.get("user-agent"),
      metadata: { provider: "auth0" },
    }).catch(() => undefined);

    const requestedReturnTo =
      req.nextUrl.searchParams.get("returnTo") ??
      req.nextUrl.searchParams.get("next");
    const destination = sanitizeReturnTo(requestedReturnTo, user);
    return NextResponse.redirect(new URL(destination, baseUrl));
  }

  if (resolution.status === "suspended") {
    await recordDeniedAuthAudit({
      reason: "suspended",
      user: resolution.user,
      provider: "auth0",
      dedupe: false,
    });
    return NextResponse.redirect(
      new URL("/login?error=account_suspended", baseUrl)
    );
  }

  if (resolution.status === "invited") {
    await recordDeniedAuthAudit({
      reason: "invited_not_activated",
      user: resolution.user,
      provider: "auth0",
      dedupe: false,
    });
    return NextResponse.redirect(
      new URL("/login?error=invite_pending", baseUrl)
    );
  }

  await recordDeniedAuthAudit({
    reason: "uninvited",
    email:
      (resolution.status === "uninvited" ? resolution.email : undefined) ??
      rawEmail.trim().toLowerCase(),
    provider: "auth0",
    dedupe: false,
  });
  return NextResponse.redirect(new URL("/login?error=uninvited", baseUrl));
}
