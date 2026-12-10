import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { canManageCourse } from "@/lib/permissions";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { CourseInteractionsClient } from "@/components/CourseInteractionsClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.teach.interactions };
}

export default async function TeacherInteractionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireRole(["teacher", "superadmin"]);
  const { id: courseId } = await params;
  if (!(await canManageCourse(user, courseId))) forbidden();

  const locale = await getLocale(user.preferredLocale);
  const courseRes = await query<{ id: string; title_es: string; title_en: string }>(
    `SELECT id, title_es, title_en FROM courses WHERE id = $1`,
    [courseId]
  );
  const course = courseRes.rows[0];
  if (!course) notFound();

  const [postsRes, studentsRes, dmsRes] = await Promise.all([
    query<{
      id: string;
      parent_id: string | null;
      author_name: string;
      author_role: string;
      is_pinned: boolean;
      is_resolved: boolean;
      content_locale: "es" | "en";
      body: string;
      created_at: Date;
    }>(
      `SELECT d.id, d.parent_id, u.full_name AS author_name, u.role AS author_role,
              d.is_pinned, d.is_resolved, d.content_locale, d.body, d.created_at
       FROM course_discussions d
       JOIN users u ON u.id = d.author_id
       WHERE d.course_id = $1
       ORDER BY d.is_pinned DESC, d.created_at DESC
       LIMIT 60`,
      [courseId]
    ),
    query<{ id: string; full_name: string; email: string }>(
      `SELECT u.id, u.full_name, u.email
       FROM enrollments e JOIN users u ON u.id = e.student_id
       WHERE e.course_id = $1 AND e.status <> 'dropped'`,
      [courseId]
    ),
    query<{
      id: string;
      sender_name: string;
      recipient_name: string;
      content_locale: "es" | "en";
      body: string;
      created_at: Date;
    }>(
      `SELECT m.id, s.full_name AS sender_name, r.full_name AS recipient_name,
              m.content_locale, m.body, m.created_at
       FROM direct_messages m
       JOIN users s ON s.id = m.sender_id
       JOIN users r ON r.id = m.recipient_id
       WHERE m.course_id = $1 AND (m.sender_id = $2 OR m.recipient_id = $2)
       ORDER BY m.created_at DESC LIMIT 30`,
      [courseId, user.id]
    ),
  ]);

  return (
    <AppShell user={user} locale={locale} activePortal="teach">
      <div className="stack">
        <div className="row">
          <Link href={`/teach/courses/${courseId}`} className="btn">
            ← {locale === "es" ? "Volver al curso" : "Back to course"}
          </Link>
        </div>
        <CourseInteractionsClient
          course={course}
          posts={postsRes.rows.map((p) => ({ ...p, created_at: p.created_at.toISOString() }))}
          recipients={studentsRes.rows}
          messages={dmsRes.rows.map((m) => ({ ...m, created_at: m.created_at.toISOString() }))}
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
          canModerate={true}
        />
      </div>
    </AppShell>
  );
}
