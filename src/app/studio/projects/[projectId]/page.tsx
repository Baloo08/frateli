import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { requireStudioAccess } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { isAiConfigured } from "@/lib/ai";
import { getObjectBuffer, getSignedReadUrl } from "@/lib/storage";
import { AppShell } from "@/components/AppShell";
import { VideoStudioClient } from "@/components/VideoStudioClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.studio.title };
}

export default async function StudioProjectDetailPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const user = await requireStudioAccess();
  const { projectId } = await params;

  if (!z.string().uuid().safeParse(projectId).success) {
    notFound();
  }

  const locale = await getLocale(user.preferredLocale);

  const projRes = await query<{
    id: string;
    owner_id: string;
    course_id: string | null;
    lesson_id: string | null;
    title: string;
    content_locale: "es" | "en";
    edl_json: Record<string, unknown> | null;
    status: string;
    latest_asset_id: string | null;
  }>(
    `SELECT id, owner_id, course_id, lesson_id, title, content_locale, edl_json, status, latest_asset_id
     FROM video_projects WHERE id = $1 LIMIT 1`,
    [projectId]
  );

  const project = projRes.rows[0];
  if (!project) notFound();
  if (project.owner_id !== user.id && user.role !== "superadmin") {
    forbidden();
  }

  const [coursesRes, lessonsRes, projectsRes, assetRes, aiReady] = await Promise.all([
    query<{ id: string; title_es: string; title_en: string }>(
      user.role === "superadmin"
        ? `SELECT id, title_es, title_en FROM courses ORDER BY created_at DESC`
        : `SELECT c.id, c.title_es, c.title_en
           FROM courses c JOIN course_teachers ct ON ct.course_id = c.id
           WHERE ct.teacher_id = $1 ORDER BY c.created_at DESC`,
      user.role === "superadmin" ? [] : [user.id]
    ),
    query<{ id: string; course_id: string; title_es: string; title_en: string }>(
      user.role === "superadmin"
        ? `SELECT l.id, m.course_id, l.title_es, l.title_en
           FROM lessons l JOIN modules m ON m.id = l.module_id
           ORDER BY m.sort_order ASC, l.sort_order ASC`
        : `SELECT l.id, m.course_id, l.title_es, l.title_en
           FROM lessons l
           JOIN modules m ON m.id = l.module_id
           JOIN course_teachers ct ON ct.course_id = m.course_id
           WHERE ct.teacher_id = $1
           ORDER BY m.sort_order ASC, l.sort_order ASC`,
      user.role === "superadmin" ? [] : [user.id]
    ),
    query<{ id: string; title: string; status: string; created_at: Date }>(
      `SELECT id, title, status, created_at FROM video_projects
       WHERE ($1 = 'superadmin' OR owner_id = $2)
       ORDER BY updated_at DESC LIMIT 10`,
      [user.role, user.id]
    ),
    project.latest_asset_id
      ? query<{
          id: string;
          storage_driver: "local" | "s3";
          raw_object_key: string | null;
          mp4_fallback_key: string | null;
          vtt_es_key: string | null;
          vtt_en_key: string | null;
          status: string;
        }>(
          `SELECT id, storage_driver, raw_object_key, mp4_fallback_key, vtt_es_key, vtt_en_key, status
           FROM video_assets WHERE id = $1 LIMIT 1`,
          [project.latest_asset_id]
        )
      : Promise.resolve({ rows: [] }),
    isAiConfigured(),
  ]);

  const asset = assetRes.rows[0] ?? null;
  let videoUrl: string | null = null;
  let initialVttText: string | null = null;
  let jobs: {
    id: string;
    job_type: string;
    status: string;
    progress_pct: number;
    error_message: string | null;
    created_at: string;
  }[] = [];

  if (asset) {
    const mediaKey = asset.mp4_fallback_key || asset.raw_object_key;
    if (mediaKey) {
      videoUrl = await getSignedReadUrl(mediaKey, asset.storage_driver).catch(() => null);
    }
    const vttKey = locale === "en" ? asset.vtt_en_key || asset.vtt_es_key : asset.vtt_es_key || asset.vtt_en_key;
    if (vttKey) {
      const buf = await getObjectBuffer(vttKey, asset.storage_driver).catch(() => null);
      if (buf) initialVttText = buf.toString("utf-8");
    }

    const jobsRes = await query<{
      id: string;
      job_type: string;
      status: string;
      progress_pct: number;
      error_message: string | null;
      created_at: Date;
    }>(
      `SELECT id, job_type, status, progress_pct, error_message, created_at
       FROM video_jobs WHERE video_asset_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [asset.id]
    );
    jobs = jobsRes.rows.map((j) => ({ ...j, created_at: j.created_at.toISOString() }));
  }

  return (
    <AppShell user={user} locale={locale} activePortal="studio" theme="studio">
      <div className="stack">
        <div className="row">
          <Link href="/studio" className="btn">
            ← {locale === "es" ? "Nuevo proyecto en Studio" : "New Studio Project"}
          </Link>
        </div>
        <VideoStudioClient
          courses={coursesRes.rows}
          lessons={lessonsRes.rows}
          recentProjects={projectsRes.rows.map((p) => ({
            ...p,
            created_at: p.created_at.toISOString(),
          }))}
          initialCourseId={project.course_id ?? ""}
          initialLessonId={project.lesson_id ?? ""}
          initialProject={{
            id: project.id,
            title: project.title,
            courseId: project.course_id ?? "",
            lessonId: project.lesson_id ?? "",
            status: project.status,
            edlJson: project.edl_json ?? {},
            videoUrl,
            vttText: initialVttText,
            jobs,
          }}
          aiConfigured={aiReady}
          locale={locale}
        />
      </div>
    </AppShell>
  );
}
