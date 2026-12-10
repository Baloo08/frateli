import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { AdminCoursesClient } from "@/components/AdminCoursesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.admin.courses };
}

export default async function AdminCoursesPage() {
  const user = await requireRole(["superadmin"]);
  const locale = await getLocale(user.preferredLocale);

  const [coursesRes, teachersRes, studentsRes] = await Promise.all([
    query<{
      id: string;
      slug: string;
      title_es: string;
      title_en: string;
      status: string;
      content_locale: "es" | "en";
      passing_grade_pct: string;
      teachers: { id: string; fullName: string; email: string; isPrimary: boolean }[];
      active_enrollments: number;
      missing_vtt_count: number;
    }>(
      `SELECT c.id, c.slug, c.title_es, c.title_en, c.status, c.content_locale,
              c.passing_grade_pct::text,
              COALESCE(
                (
                  SELECT json_agg(
                    json_build_object(
                      'id', u.id,
                      'fullName', u.full_name,
                      'email', u.email,
                      'isPrimary', ct.is_primary
                    )
                    ORDER BY ct.is_primary DESC, u.full_name ASC
                  )
                  FROM course_teachers ct
                  JOIN users u ON u.id = ct.teacher_id
                  WHERE ct.course_id = c.id
                ),
                '[]'::json
              ) AS teachers,
              (
                SELECT COUNT(*)::int
                FROM enrollments e
                WHERE e.course_id = c.id AND e.status <> 'dropped'
              ) AS active_enrollments,
              (
                SELECT COUNT(*)::int
                FROM lessons l
                JOIN modules m ON m.id = l.module_id
                LEFT JOIN video_assets va ON va.id = l.video_asset_id
                WHERE m.course_id = c.id
                  AND l.lesson_type = 'video'
                  AND (va.id IS NULL OR (va.vtt_es_key IS NULL AND va.vtt_en_key IS NULL))
              ) AS missing_vtt_count
       FROM courses c
       ORDER BY c.created_at DESC`
    ),
    query<{ id: string; full_name: string; email: string }>(
      `SELECT id, full_name, email
       FROM users
       WHERE role IN ('teacher', 'superadmin') AND status = 'active'
       ORDER BY full_name ASC`
    ),
    query<{ id: string; full_name: string; email: string }>(
      `SELECT id, full_name, email
       FROM users
       WHERE role = 'student' AND status = 'active'
       ORDER BY full_name ASC`
    ),
  ]);

  return (
    <AppShell user={user} locale={locale} activePortal="admin">
      <div className="stack">
        <div className="row">
          <Link href="/admin" className="btn">
            ← {locale === "es" ? "Volver a Admin" : "Back to Admin"}
          </Link>
        </div>
        <AdminCoursesClient
          initialCourses={coursesRes.rows}
          teachers={teachersRes.rows}
          students={studentsRes.rows}
          locale={locale}
        />
      </div>
    </AppShell>
  );
}
