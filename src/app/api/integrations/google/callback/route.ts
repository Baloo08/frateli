import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserResolution } from "@/lib/auth";
import { saveGoogleOAuthTokens } from "@/lib/google";
import { getAppBaseUrl } from "@/lib/env";
import { logAudit } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const appUrl = getAppBaseUrl();
  const resolution = await getCurrentUserResolution();
  if (resolution.status === "anonymous") {
    return NextResponse.redirect(new URL("/login", appUrl));
  }
  if (resolution.status !== "ok" || resolution.user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = resolution.user;

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const cookieStore = await cookies();
  const expectedState = cookieStore.get("frateli_google_oauth_state")?.value;
  cookieStore.delete("frateli_google_oauth_state");

  if (!code || !state || state !== expectedState) {
    return NextResponse.redirect(new URL("/admin/resources?google=oauth_error", appUrl));
  }

  try {
    const { accountEmail } = await saveGoogleOAuthTokens(code, user.id);
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "admin",
      action: "integration.google_connected",
      resourceType: "google_integration",
      resourceId: accountEmail,
    });
    return NextResponse.redirect(new URL("/admin/resources?google=connected", appUrl));
  } catch (err) {
    console.error("[google-oauth] Callback error:", err);
    return NextResponse.redirect(new URL("/admin/resources?google=oauth_error", appUrl));
  }
}
