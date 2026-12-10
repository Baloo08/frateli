import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { AdminTeachersClient } from "@/components/AdminTeachersClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.admin.teachers };
}

export default async function AdminTeachersPage() {
  const user = await requireRole(["superadmin"]);
  const locale = await getLocale(user.preferredLocale);

  const res = await query<{
    id: string;
    email: string;
    full_name: string;
    status: string;
    preferred_locale: "es" | "en";
    video_editor_enabled: boolean;
    storage_quota_bytes: string;
    invite_expires_at: Date | null;
    specialty_es: string | null;
    specialty_en: string | null;
    can_publish_courses: boolean | null;
    used_bytes: string;
  }>(
    `SELECT u.id, u.email, u.full_name, u.status, u.preferred_locale,
            u.video_editor_enabled, u.storage_quota_bytes::text, u.invite_expires_at,
            tp.specialty_es, tp.specialty_en, tp.can_publish_courses,
            COALESCE((SELECT SUM(va.total_size_bytes) FROM video_assets va WHERE va.owner_id = u.id), 0)::text AS used_bytes
     FROM users u
     LEFT JOIN teacher_profiles tp ON tp.user_id = u.id
     WHERE u.role = 'teacher'
     ORDER BY u.created_at DESC`
  );

  const superadminsRes = await query<{
    id: string;
    email: string;
    full_name: string;
    status: string;
  }>(
    `SELECT id, email, full_name, status
     FROM users
     WHERE role = 'superadmin'
     ORDER BY created_at ASC`
  );

  return (
    <AppShell user={user} locale={locale} activePortal="admin">
      <div className="stack">
        <div className="row">
          <Link href="/admin" className="btn">
            ← {locale === "es" ? "Volver a Admin" : "Back to Admin"}
          </Link>
        </div>
        <AdminTeachersClient
          initialTeachers={res.rows.map((r) => ({
            ...r,
            invite_expires_at: r.invite_expires_at ? r.invite_expires_at.toISOString() : null,
            can_publish_courses: r.can_publish_courses ?? true,
          }))}
          initialSuperadmins={superadminsRes.rows}
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
        />
      </div>
    </AppShell>
  );
}
