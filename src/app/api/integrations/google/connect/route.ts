import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import { buildGoogleConsentUrl, isGoogleOAuthConfigured } from "@/lib/google";
import { getAppBaseUrl } from "@/lib/env";

export async function GET() {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/admin/resources?google=missing_env", getAppBaseUrl())
    );
  }

  const state = randomToken(16);
  const cookieStore = await cookies();
  cookieStore.set("frateli_google_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: getAppBaseUrl().startsWith("https://"),
    path: "/",
    maxAge: 600,
  });

  const url = buildGoogleConsentUrl(state);
  return NextResponse.redirect(url);
}
