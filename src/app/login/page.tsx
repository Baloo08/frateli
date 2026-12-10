import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getCurrentUserResolution,
  sanitizeReturnTo,
  sanitizeSafePath,
} from "@/lib/auth";
import { isAuth0Configured } from "@/lib/auth0";
import { getLocale, getMessages } from "@/i18n";
import { AppShell } from "@/components/AppShell";
import { LoginForm } from "@/components/LoginForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.auth.title };
}

export type LoginErrorCode =
  | "uninvited"
  | "account_suspended"
  | "invite_pending"
  | "auth_required"
  | "auth0_unconfigured";

function normalizeErrorCode(raw?: string): LoginErrorCode | null {
  switch (raw) {
    case "uninvited":
    case "account_suspended":
    case "invite_pending":
    case "auth_required":
    case "auth0_unconfigured":
      return raw;
    default:
      return null;
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; next?: string; error?: string; auth0?: string }>;
}) {
  const sp = await searchParams;
  const rawReturnTo = sp.returnTo ?? sp.next ?? null;
  const safeReturnTo = sanitizeSafePath(rawReturnTo, "");

  const resolution = await getCurrentUserResolution().catch(() => ({
    status: "anonymous" as const,
  }));

  if (resolution.status === "ok") {
    redirect(sanitizeReturnTo(safeReturnTo, resolution.user));
  }

  let authError: LoginErrorCode | null =
    sp.auth0 === "unconfigured"
      ? "auth0_unconfigured"
      : normalizeErrorCode(sp.error);
  let auth0Email: string | null = null;

  if (resolution.status === "suspended") {
    authError = "account_suspended";
    auth0Email = resolution.user.email;
  } else if (resolution.status === "invited") {
    authError = "invite_pending";
    auth0Email = resolution.user.email;
  } else if (resolution.status === "uninvited") {
    authError = "uninvited";
    auth0Email = resolution.email ?? null;
  }

  const locale = await getLocale();
  const auth0Enabled = isAuth0Configured();

  return (
    <AppShell user={null} locale={locale}>
      <div style={{ maxWidth: "520px", margin: "24px auto" }}>
        <LoginForm
          locale={locale}
          auth0Enabled={auth0Enabled}
          returnTo={safeReturnTo || null}
          authError={authError}
          auth0Email={auth0Email}
        />
      </div>
    </AppShell>
  );
}
