import type { Metadata } from "next";
import Link from "next/link";
import { getDefaultPortalPath, requireUser } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { AppShell } from "@/components/AppShell";
import { PreferencesClient } from "@/components/PreferencesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return {
    title: m.preferences.title,
  };
}

export default async function AccountPreferencesPage() {
  const user = await requireUser();
  const locale = await getLocale(user.preferredLocale);
  const m = getMessages(locale);

  return (
    <AppShell user={user} locale={locale} activePortal="preferences">
      <div className="stack">
        <div className="row">
          <Link href={getDefaultPortalPath(user.role)} className="btn">
            ← {m.common.back}
          </Link>
        </div>
        <PreferencesClient
          locale={locale}
          initialPreferredLocale={user.preferredLocale}
          initialShortcutsMode={user.keyboardShortcutsMode ?? "single_key"}
          initialTimeZone={user.timeZone ?? "UTC"}
        />
      </div>
    </AppShell>
  );
}
