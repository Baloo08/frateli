import { getCurrentUserResolution } from "@/lib/auth";
import { isAuth0Configured } from "@/lib/auth0";
import { query } from "@/lib/db";
import { getLocale } from "@/i18n";
import { ForbiddenView, type ForbiddenVariant } from "@/components/ForbiddenView";

export const dynamic = "force-dynamic";

export default async function StudioForbiddenPage() {
  const resolution = await getCurrentUserResolution().catch(() => ({
    status: "anonymous" as const,
  }));

  const preferredLocale =
    resolution.status === "ok" ||
    resolution.status === "suspended" ||
    resolution.status === "invited"
      ? resolution.user.preferredLocale
      : undefined;
  const locale = await getLocale(preferredLocale);
  const auth0Enabled = isAuth0Configured();

  let variant: ForbiddenVariant = "cross_portal";
  let user = null;
  let email: string | null = null;
  let hasPendingStudioRequest = false;

  if (resolution.status === "suspended") {
    variant = "suspended";
    email = resolution.user.email;
  } else if (resolution.status === "invited") {
    variant = "invited";
    email = resolution.user.email;
  } else if (resolution.status === "uninvited") {
    variant = "uninvited";
    email = resolution.email ?? null;
  } else if (resolution.status === "ok") {
    user = resolution.user;
    email = resolution.user.email;
    if (resolution.user.role === "teacher") {
      variant = "studio_locked";
      const reqRes = await query(
        `SELECT 1 FROM capability_requests
         WHERE teacher_id = $1 AND capability = 'video_editor_enabled' AND status = 'pending'
         LIMIT 1`,
        [resolution.user.id]
      ).catch(() => ({ rowCount: 0 }));
      hasPendingStudioRequest = (reqRes.rowCount ?? 0) > 0;
    } else {
      variant = "cross_portal";
    }
  }

  return (
    <ForbiddenView
      variant={variant}
      locale={locale}
      user={user}
      email={email}
      auth0Enabled={auth0Enabled}
      hasPendingStudioRequest={hasPendingStudioRequest}
    />
  );
}
