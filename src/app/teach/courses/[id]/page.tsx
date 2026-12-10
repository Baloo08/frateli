import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { hasStudioAccess, requireRole } from "@/lib/auth";
import { canManageCourse } from "@/lib/permissions";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { isAiConfigured, type VisualAidItem } from "@/lib/ai";
import { getActiveGoogleIntegration } from "@/lib/google";
import { getSignedReadUrl } from "@/lib/storage";
import { listInteractiveResources } from "@/lib/interactive-resources";
import { AppShell } from "@/components/AppShell";
import { TeacherCourseClient } from "@/components/TeacherCourseClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.teach.curriculum };
}

export default async function TeacherCoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ suggestedLessonId?: string }>;
}) {
  const user = await requireRole(["teacher", "superadmin"]);
  const { id: courseId } = await params;
  const sp = await searchParams;

  if (!(await canManageCourse(user, courseId))) {
    forbidden();
  }

  const locale = await getLocale(user.preferredLocale);

  const courseRes = await query<{
    id: string;
    title_es: string;
    title_en: string;
    status: string;
    content_locale: "es" | "en";
  }>(
    `SELECT id, title_es, title_en, status, content_locale FROM courses WHERE id = $1`,
    [courseId]
  );
  const course = courseRes.rows[0];
  if (!course) notFound();

  const [
    modulesRes,
    lessonsRes,
    resourcesRes,
    calendarRes,
    googleIntegration,
    aiReady,
    interactiveResources,
    usageRes,
  ] = await Promise.all([
    query<{ id: string; title_es: string; title_en: string; sort_order: number }>(
      `SELECT id, title_es, title_en, sort_order FROM modules WHERE course_id = $1 ORDER BY sort_order ASC`,
      [courseId]
    ),
    query<{
      id: string;
      module_id: string;
      lesson_type: string;
      title_es: string;
      title_en: string;
      content_md_es: string | null;
      content_md_en: string | null;
      content_locale: "es" | "en";
      is_published: boolean;
      support_md_es: string | null;
      support_md_en: string | null;
      visual_aids_json: VisualAidItem[];
      sort_order: number;
      video_asset_id: string | null;
      vtt_es_key: string | null;
      vtt_en_key: string | null;
      video_job_status: string | null;
    }>(
      `SELECT l.id, l.module_id, l.lesson_type, l.title_es, l.title_en,
              l.content_md_es, l.content_md_en, l.content_locale, l.is_published,
              l.support_md_es, l.support_md_en, l.visual_aids_json,
              l.sort_order, l.video_asset_id,
              va.vtt_es_key, va.vtt_en_key,
              (
                SELECT vj.status
                FROM video_jobs vj
                WHERE vj.video_asset_id = va.id
                ORDER BY vj.created_at DESC
                LIMIT 1
              ) AS video_job_status
       FROM lessons l
       JOIN modules m ON m.id = l.module_id
       LEFT JOIN video_assets va ON va.id = l.video_asset_id
       WHERE m.course_id = $1
       ORDER BY m.sort_order ASC, l.sort_order ASC`,
      [courseId]
    ),
    query<{
      id: string;
      lesson_id: string;
      title_es: string;
      title_en: string;
      source_provider: string;
      external_web_url: string | null;
    }>(
      `SELECT r.id, r.lesson_id, r.title_es, r.title_en, r.source_provider, r.external_web_url
       FROM lesson_resources r
       JOIN lessons l ON l.id = r.lesson_id
       JOIN modules m ON m.id = l.module_id
       WHERE m.course_id = $1 ORDER BY r.created_at DESC`,
      [courseId]
    ),
    query<{ id: string; title: string; starts_at: Date; meet_link: string | null; html_link: string | null }>(
      `SELECT id, title, starts_at, meet_link, html_link
       FROM course_calendar_events WHERE course_id = $1 ORDER BY starts_at ASC`,
      [courseId]
    ),
    getActiveGoogleIntegration().catch(() => null),
    isAiConfigured(),
    listInteractiveResources({ courseId, includeCourseMeta: true }),
    query<{ used_bytes: string }>(
      `SELECT COALESCE((SELECT SUM(total_size_bytes) FROM video_assets WHERE owner_id = $1), 0)::text AS used_bytes`,
      [user.id]
    ).catch(() => ({ rows: [{ used_bytes: "0" }] })),
  ]);

  const enrichedLessons = await Promise.all(
    lessonsRes.rows.map(async (l) => {
      const aids = Array.isArray(l.visual_aids_json) ? l.visual_aids_json : [];
      const resolvedAids = await Promise.all(
        aids.map(async (a) => ({
          ...a,
          imageUrl:
            a.imageKey && a.storageDriver
              ? await getSignedReadUrl(a.imageKey, a.storageDriver)
              : null,
        }))
      );
      return {
        ...l,
        visual_aids: resolvedAids,
      };
    })
  );

  return (
    <AppShell user={user} locale={locale} activePortal="teach">
      <div className="stack">
        <div className="row">
          <Link href="/teach" className="btn">
            ← {locale === "es" ? "Mis cursos" : "My courses"}
          </Link>
          <Link href={`/teach/courses/${courseId}/assessments`} className="btn">
            {locale === "es" ? "Evaluaciones y prácticas" : "Assessments & Practices"}
          </Link>
          <Link href={`/teach/courses/${courseId}/interactions`} className="btn">
            {locale === "es" ? "Foro y mensajes" : "Q&A & Messages"}
          </Link>
        </div>

        <TeacherCourseClient
          course={course}
          modules={modulesRes.rows}
          lessons={enrichedLessons}
          resources={resourcesRes.rows}
          interactiveResources={interactiveResources}
          calendarEvents={calendarRes.rows.map((e) => ({ ...e, starts_at: e.starts_at.toISOString() }))}
          aiConfigured={aiReady}
          googleConnected={Boolean(googleIntegration)}
          canStudio={hasStudioAccess(user)}
          canPublishCourses={user.role === "superadmin" || user.canPublishCourses === true}
          storageQuotaBytes={user.storageQuotaBytes}
          usedStorageBytes={Number(usageRes.rows[0]?.used_bytes ?? "0")}
          initialSuggestedLessonId={sp.suggestedLessonId || null}
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
        />
      </div>
    </AppShell>
  );
}
