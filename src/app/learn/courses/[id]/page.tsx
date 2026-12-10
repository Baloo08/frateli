import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { canAccessCourseAsStudent } from "@/lib/permissions";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { getSignedReadUrl } from "@/lib/storage";
import { renderSafeMarkdown } from "@/lib/markdown";
import type { VisualAidItem } from "@/lib/ai";
import {
  getLessonInteractiveResources,
  listInteractiveResources,
  type InteractiveResourceRecord,
} from "@/lib/interactive-resources";
import {
  guidedNotesSchema,
  praxisWorkshopSchema,
  projectInterpolatedFeedback,
  projectSafeInterpolatedQuestion,
  workedExamplesSchema,
} from "@/lib/nous";
import { AppShell } from "@/components/AppShell";
import { StudentCourseClient, type NousModuleMetadata } from "@/components/StudentCourseClient";
import type { CompanionCourseInfo } from "@/components/NousPraxisWorkshop";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.learn.myLearning };
}

export default async function StudentCoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lessonId?: string }>;
}) {
  const user = await requireUser();
  const { id: courseId } = await params;
  const sp = await searchParams;

  if (!(await canAccessCourseAsStudent(user, courseId))) {
    forbidden();
  }

  const locale = await getLocale(user.preferredLocale);

  const courseRes = await query<{
    id: string;
    slug: string;
    title_es: string;
    title_en: string;
    passing_grade_pct: string;
  }>(`SELECT id, slug, title_es, title_en, passing_grade_pct::text FROM courses WHERE id = $1`, [
    courseId,
  ]);
  const course = courseRes.rows[0];
  if (!course) notFound();

  const [enrRes, modulesRes, lessonsRes, assessmentsRes, calendarRes, interactiveCountsRes] =
    await Promise.all([
      query<{
        id: string;
        progress_pct: string;
        final_grade_pct: string | null;
        status: string;
        assessment_time_multiplier: string;
        assessment_untimed: boolean;
      }>(
        `SELECT id, progress_pct::text, final_grade_pct::text, status,
                assessment_time_multiplier::text, assessment_untimed
         FROM enrollments WHERE student_id = $1 AND course_id = $2 LIMIT 1`,
        [user.id, courseId]
      ),
      query<{
        id: string;
        title_es: string;
        title_en: string;
        sort_order: number;
        nous_enabled: boolean;
        nous_metadata_json: unknown;
      }>(
        `SELECT id, title_es, title_en, sort_order, nous_enabled, nous_metadata_json
         FROM modules WHERE course_id = $1 ORDER BY sort_order ASC`,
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
        support_md_es: string | null;
        support_md_en: string | null;
        visual_aids_json: VisualAidItem[];
        content_locale: "es" | "en";
        video_asset_id: string | null;
        nous_stage: number | null;
        external_video_url: string | null;
        external_vtt_es_url: string | null;
        external_vtt_en_url: string | null;
        interpolated_at_sec: number | null;
        interpolated_question_json: unknown;
        guided_notes_json: unknown;
        worked_examples_json: unknown;
        praxis_workshop_json: unknown;
        mp4_fallback_key: string | null;
        vtt_es_key: string | null;
        vtt_en_key: string | null;
        storage_driver: "local" | "s3" | null;
      }>(
        `SELECT l.id, l.module_id, l.lesson_type, l.title_es, l.title_en,
                l.content_md_es, l.content_md_en, l.support_md_es, l.support_md_en,
                l.visual_aids_json, l.content_locale, l.video_asset_id,
                l.nous_stage, l.external_video_url, l.external_vtt_es_url, l.external_vtt_en_url,
                l.interpolated_at_sec, l.interpolated_question_json,
                l.guided_notes_json, l.worked_examples_json, l.praxis_workshop_json,
                va.mp4_fallback_key, va.vtt_es_key, va.vtt_en_key, va.storage_driver
         FROM lessons l
         JOIN modules m ON m.id = l.module_id
         LEFT JOIN video_assets va ON va.id = l.video_asset_id
         WHERE m.course_id = $1 AND l.is_published = true
         ORDER BY m.sort_order ASC, l.sort_order ASC`,
        [courseId]
      ),
      query<{
        id: string;
        lesson_id: string | null;
        assessment_type: "graded" | "practice";
        title_es: string;
        title_en: string;
        passing_score_pct: string;
        time_limit_min: number | null;
        max_attempts: number;
      }>(
        `SELECT id, lesson_id, assessment_type, title_es, title_en, passing_score_pct::text,
                time_limit_min, max_attempts
         FROM assessments WHERE course_id = $1 AND is_published = true
         ORDER BY assessment_type DESC, created_at ASC`,
        [courseId]
      ),
      query<{ id: string; title: string; starts_at: Date; meet_link: string | null }>(
        `SELECT id, title, starts_at, meet_link FROM course_calendar_events WHERE course_id = $1 ORDER BY starts_at ASC`,
        [courseId]
      ),
      query<{ lesson_id: string; count: number }>(
        `SELECT lesson_id, COUNT(*)::int AS count
         FROM interactive_resources
         WHERE course_id = $1 AND is_published = true AND lesson_id IS NOT NULL
         GROUP BY lesson_id`,
        [courseId]
      ).catch(() => ({ rows: [] })),
    ]);

  const interactiveCountMap = new Map<string, number>();
  interactiveCountsRes.rows.forEach((r) => interactiveCountMap.set(r.lesson_id, r.count));

  const enrollment = enrRes.rows[0] ?? null;
  const completedSet = new Set<string>();
  const progressMap = new Map<
    string,
    {
      watched_sec: number;
      last_position_sec: number;
      interpolated_answered: boolean;
      interpolated_answer_index: number | null;
      nous_reflection: string | null;
      praxis_essay_text: string | null;
      praxis_oral_checked: boolean;
    }
  >();

  if (enrollment) {
    const lpRes = await query<{
      lesson_id: string;
      is_completed: boolean;
      watched_sec: number;
      last_position_sec: number;
      interpolated_answered: boolean;
      interpolated_answer_index: number | null;
      nous_reflection: string | null;
      praxis_essay_text: string | null;
      praxis_oral_checked: boolean;
    }>(
      `SELECT lesson_id, is_completed, watched_sec, last_position_sec,
              interpolated_answered, interpolated_answer_index,
              nous_reflection, praxis_essay_text, praxis_oral_checked
       FROM lesson_progress WHERE enrollment_id = $1`,
      [enrollment.id]
    );
    lpRes.rows.forEach((r) => {
      if (r.is_completed) completedSet.add(r.lesson_id);
      progressMap.set(r.lesson_id, {
        watched_sec: Number(r.watched_sec) || 0,
        last_position_sec: Number(r.last_position_sec) || 0,
        interpolated_answered: Boolean(r.interpolated_answered),
        interpolated_answer_index: r.interpolated_answer_index ?? null,
        nous_reflection: r.nous_reflection ?? null,
        praxis_essay_text: r.praxis_essay_text ?? null,
        praxis_oral_checked: Boolean(r.praxis_oral_checked),
      });
    });
  }

  const activeLesson =
    lessonsRes.rows.find((l) => l.id === sp.lessonId) || lessonsRes.rows[0] || null;

  let videoUrl: string | null = null;
  let vttUrl: string | null = null;
  let resources: { id: string; title: string; href: string; external: boolean }[] = [];
  let resolvedVisualAids: (VisualAidItem & { imageUrl: string | null })[] = [];
  let lessonInteractiveResources: InteractiveResourceRecord[] = [];

  if (activeLesson) {
    if (activeLesson.mp4_fallback_key && activeLesson.storage_driver) {
      videoUrl = await getSignedReadUrl(activeLesson.mp4_fallback_key, activeLesson.storage_driver);
    } else if (activeLesson.external_video_url) {
      videoUrl = activeLesson.external_video_url;
    }

    const vttKey =
      locale === "en"
        ? activeLesson.vtt_en_key || activeLesson.vtt_es_key
        : activeLesson.vtt_es_key || activeLesson.vtt_en_key;
    if (vttKey && activeLesson.storage_driver) {
      vttUrl = await getSignedReadUrl(vttKey, activeLesson.storage_driver);
    } else {
      vttUrl =
        (locale === "en"
          ? activeLesson.external_vtt_en_url || activeLesson.external_vtt_es_url
          : activeLesson.external_vtt_es_url || activeLesson.external_vtt_en_url) || null;
    }

    const rawAids = Array.isArray(activeLesson.visual_aids_json)
      ? activeLesson.visual_aids_json
      : [];

    const [aidsWithUrls, resRows, lessonInteractive, courseWideInteractive] = await Promise.all([
      Promise.all(
        rawAids.map(async (aid) => ({
          ...aid,
          imageUrl:
            aid.imageKey && aid.storageDriver
              ? await getSignedReadUrl(aid.imageKey, aid.storageDriver)
              : null,
        }))
      ),
      query<{
        id: string;
        title_es: string;
        title_en: string;
        storage_driver: "local" | "s3" | "external";
        file_key: string;
        external_web_url: string | null;
      }>(
        `SELECT id, title_es, title_en, storage_driver, file_key, external_web_url
         FROM lesson_resources WHERE lesson_id = $1 ORDER BY created_at ASC`,
        [activeLesson.id]
      ),
      getLessonInteractiveResources(activeLesson.id),
      listInteractiveResources({ courseId, publishedOnly: true }).then((rows) =>
        rows.filter((r) => !r.lesson_id)
      ),
    ]);

    resolvedVisualAids = aidsWithUrls;
    lessonInteractiveResources = [...lessonInteractive, ...courseWideInteractive];

    resources = await Promise.all(
      resRows.rows.map(async (r) => ({
        id: r.id,
        title: locale === "es" ? r.title_es : r.title_en,
        href:
          r.storage_driver === "external"
            ? r.external_web_url || r.file_key
            : await getSignedReadUrl(r.file_key, r.storage_driver),
        external: r.storage_driver === "external",
      }))
    );
  }

  // Strictly omit correct_answer_json, explanation_es, explanation_en, and distractor_autopsy_json!
  const assessmentsWithQuestions = await Promise.all(
    assessmentsRes.rows.map(async (a) => {
      const [qRes, attemptsRes] = await Promise.all([
        query<{
          id: string;
          question_type: string;
          prompt_es: string;
          prompt_en: string;
          options_json: { es?: string[]; en?: string[] };
          thematic_axis_es: string | null;
          thematic_axis_en: string | null;
        }>(
          `SELECT id, question_type, prompt_es, prompt_en, options_json,
                  thematic_axis_es, thematic_axis_en
           FROM assessment_questions WHERE assessment_id = $1 ORDER BY sort_order ASC`,
          [a.id]
        ),
        query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM assessment_submissions
           WHERE assessment_id = $1 AND student_id = $2`,
          [a.id, user.id]
        ),
      ]);
      return {
        ...a,
        attemptsUsed: Number(attemptsRes.rows[0]?.count ?? "0"),
        questions: qRes.rows,
      };
    })
  );

  const primaryContentMd = activeLesson
    ? locale === "es"
      ? activeLesson.content_md_es
      : activeLesson.content_md_en
    : null;
  const fallbackContentMd = activeLesson
    ? locale === "es"
      ? activeLesson.content_md_en
      : activeLesson.content_md_es
    : null;
  const contentFallbackLocale: "es" | "en" | undefined =
    activeLesson && !primaryContentMd?.trim() && fallbackContentMd?.trim()
      ? locale === "es"
        ? "en"
        : "es"
      : undefined;
  const activeHtml = activeLesson
    ? renderSafeMarkdown(
        (primaryContentMd?.trim() ? primaryContentMd : fallbackContentMd) || ""
      )
    : "";

  const primarySupportMd = activeLesson
    ? locale === "es"
      ? activeLesson.support_md_es
      : activeLesson.support_md_en
    : null;
  const fallbackSupportMd = activeLesson
    ? locale === "es"
      ? activeLesson.support_md_en
      : activeLesson.support_md_es
    : null;
  const supportFallbackLocale: "es" | "en" | undefined =
    activeLesson && !primarySupportMd?.trim() && fallbackSupportMd?.trim()
      ? locale === "es"
        ? "en"
        : "es"
      : undefined;
  const activeSupportHtml = activeLesson
    ? renderSafeMarkdown(
        (primarySupportMd?.trim() ? primarySupportMd : fallbackSupportMd) || ""
      )
    : "";

  const activeProgress = activeLesson ? progressMap.get(activeLesson.id) : undefined;

  const interpolatedQuestion = activeLesson
    ? projectSafeInterpolatedQuestion(
        activeLesson.interpolated_question_json,
        activeLesson.interpolated_at_sec
      )
    : null;
  const interpolatedFeedback = activeLesson
    ? projectInterpolatedFeedback(
        activeLesson.interpolated_question_json,
        Boolean(activeProgress?.interpolated_answered),
        activeProgress?.interpolated_answer_index ?? null
      )
    : null;

  const parsedGuidedNotes = activeLesson?.guided_notes_json
    ? guidedNotesSchema.safeParse(activeLesson.guided_notes_json)
    : null;
  const guidedNotes = parsedGuidedNotes?.success ? parsedGuidedNotes.data : null;

  const parsedWorkedExamples = activeLesson?.worked_examples_json
    ? workedExamplesSchema.safeParse(activeLesson.worked_examples_json)
    : null;
  const workedExamples = parsedWorkedExamples?.success ? parsedWorkedExamples.data : null;

  const parsedPraxisWorkshop = activeLesson?.praxis_workshop_json
    ? praxisWorkshopSchema.safeParse(activeLesson.praxis_workshop_json)
    : null;
  const praxisWorkshop = parsedPraxisWorkshop?.success ? parsedPraxisWorkshop.data : null;

  const activeModuleRow = activeLesson
    ? modulesRes.rows.find((m) => m.id === activeLesson.module_id) ?? null
    : modulesRes.rows[0] ?? null;
  const activeModuleMeta =
    activeModuleRow?.nous_metadata_json && typeof activeModuleRow.nous_metadata_json === "object"
      ? (activeModuleRow.nous_metadata_json as NousModuleMetadata)
      : null;

  let companionCourse: CompanionCourseInfo | null = null;
  const companionSlug =
    praxisWorkshop?.targetCourseSlug || activeModuleMeta?.companionCourseSlug || null;
  if (companionSlug && companionSlug !== course.slug) {
    const compRes = await query<{
      id: string;
      slug: string;
      title_es: string;
      title_en: string;
    }>(
      `SELECT id, slug, title_es, title_en
       FROM courses
       WHERE slug = $1 AND status = 'published'
       LIMIT 1`,
      [companionSlug]
    );
    const comp = compRes.rows[0];
    if (comp) {
      const compEnrRes = await query<{ id: string }>(
        `SELECT id FROM enrollments
         WHERE student_id = $1 AND course_id = $2 AND status <> 'dropped'
         LIMIT 1`,
        [user.id, comp.id]
      );
      companionCourse = {
        id: comp.id,
        slug: comp.slug,
        titleEs: comp.title_es,
        titleEn: comp.title_en,
        enrolled: Boolean(compEnrRes.rowCount),
      };
    }
  }

  return (
    <AppShell user={user} locale={locale} activePortal="learn">
      <div className="stack">
        <div className="row">
          <Link href="/learn" className="btn">
            ← {locale === "es" ? "Mi Aprendizaje" : "My Learning"}
          </Link>
          <Link href="/learn/grades" className="btn">
            {locale === "es" ? "Mis Notas" : "My Grades"}
          </Link>
          <Link href="/learn/certificates" className="btn">
            {locale === "es" ? "Mis certificados" : "My certificates"}
          </Link>
        </div>

        <StudentCourseClient
          course={course}
          enrollment={enrollment}
          modules={modulesRes.rows.map((mod) => ({
            id: mod.id,
            title_es: mod.title_es,
            title_en: mod.title_en,
            nousEnabled: Boolean(mod.nous_enabled),
            nousMetadata:
              mod.nous_metadata_json && typeof mod.nous_metadata_json === "object"
                ? (mod.nous_metadata_json as NousModuleMetadata)
                : null,
          }))}
          lessons={lessonsRes.rows.map((l) => ({
            id: l.id,
            module_id: l.module_id,
            lesson_type: l.lesson_type,
            title_es: l.title_es,
            title_en: l.title_en,
            completed: completedSet.has(l.id),
            interactiveCount: interactiveCountMap.get(l.id) ?? 0,
            nousStage: l.nous_stage ?? null,
          }))}
          activeLesson={
            activeLesson
              ? {
                  id: activeLesson.id,
                  title: locale === "es" ? activeLesson.title_es : activeLesson.title_en,
                  contentLocale: activeLesson.content_locale,
                  contentFallbackLocale,
                  supportFallbackLocale,
                  htmlContent: activeHtml,
                  supportHtml: activeSupportHtml,
                  visualAids: resolvedVisualAids,
                  interactiveResources: lessonInteractiveResources,
                  videoUrl,
                  vttUrl,
                  resources,
                  completed: completedSet.has(activeLesson.id),
                  watchedSec: activeProgress?.watched_sec ?? 0,
                  lastPositionSec: activeProgress?.last_position_sec ?? 0,
                  nousStage: activeLesson.nous_stage ?? null,
                  interpolatedQuestion,
                  interpolatedFeedback,
                  guidedNotes,
                  workedExamples,
                  praxisWorkshop,
                  nousReflection: activeProgress?.nous_reflection ?? null,
                  praxisEssayText: activeProgress?.praxis_essay_text ?? null,
                  praxisOralChecked: activeProgress?.praxis_oral_checked ?? false,
                }
              : null
          }
          assessments={assessmentsWithQuestions}
          calendarEvents={calendarRes.rows.map((ev) => ({
            ...ev,
            starts_at: ev.starts_at.toISOString(),
          }))}
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
          companionCourse={companionCourse}
        />
      </div>
    </AppShell>
  );
}
