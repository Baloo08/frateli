import { NextResponse } from "next/server";
import { destroySession, getCurrentUser } from "@/lib/auth";
import { getAuth0Session, isAuth0Configured } from "@/lib/auth0";
import { logAudit } from "@/lib/audit";

export async function POST() {
  const user = await getCurrentUser().catch(() => null);
  const hasAuth0Session = isAuth0Configured()
    ? Boolean(await getAuth0Session())
    : false;

  await destroySession();

  if (user) {
    await logAudit({
      actorId: user.id,
      actorRole: user.role,
      portalContext: "system",
      action: "auth.session_revoked",
      resourceType: "user_session",
      resourceId: user.id,
    }).catch(() => undefined);
  }

  return NextResponse.json({
    ok: true,
    redirectTo: hasAuth0Session ? "/auth/logout" : "/login",
  });
}
