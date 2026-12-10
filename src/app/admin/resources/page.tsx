import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser, requireRole } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { getActiveStorageDriver } from "@/lib/storage";
import { getAiProviderStatus } from "@/lib/ai";
import { getActiveGoogleIntegration, isGoogleOAuthConfigured } from "@/lib/google";
import { getEnv } from "@/lib/env";
import { query } from "@/lib/db";
import { getCacheRedis } from "@/lib/redis";
import { listInteractiveResources } from "@/lib/interactive-resources";
import { AppShell } from "@/components/AppShell";
import { AdminResourcesClient } from "@/components/AdminResourcesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.admin.resources };
}

export default async function AdminResourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const user = await requireRole(["superadmin"]);
  const locale = await getLocale(user.preferredLocale);
  const params = await searchParams;
  const env = getEnv();
  const todayKey = `rl:smtp:daily:${new Date().toISOString().slice(0, 10)}`;

  const [
    integration,
    aiStatus,
    interactiveResources,
    coursesRes,
    lessonsRes,
    videoJobsRes,
    teacherQuotasRes,
    smtpCountRaw,
  ] = await Promise.all([
    getActiveGoogleIntegration().catch(() => null),
    getAiProviderStatus(),
    listInteractiveResources({ includeCourseMeta: true }),
    query<{ id: string; title_es: string; title_en: string }>(
      `SELECT id, title_es, title_en FROM courses ORDER BY created_at DESC`
    ),
    query<{ id: string; course_id: string; title_es: string; title_en: string }>(
      `SELECT l.id, m.course_id, l.title_es, l.title_en
       FROM lessons l
       JOIN modules m ON m.id = l.module_id
       ORDER BY m.sort_order ASC, l.sort_order ASC`
    ),
    query<{
      id: string;
      video_asset_id: string;
      bullmq_job_id: string | null;
      job_type: string;
      status: string;
      progress_pct: number;
      attempts: number;
      error_message: string | null;
      created_at: Date;
      project_title: string | null;
      owner_email: string | null;
    }>(
      `SELECT vj.id, vj.video_asset_id, vj.bullmq_job_id, vj.job_type, vj.status,
              vj.progress_pct, vj.attempts, vj.error_message, vj.created_at,
              vp.title AS project_title, u.email AS owner_email
       FROM video_jobs vj
       JOIN video_assets va ON va.id = vj.video_asset_id
       LEFT JOIN video_projects vp ON vp.id = va.project_id
       LEFT JOIN users u ON u.id = va.owner_id
       ORDER BY vj.created_at DESC
       LIMIT 30`
    ).catch(() => ({ rows: [] })),
    query<{
      id: string;
      full_name: string;
      email: string;
      storage_quota_bytes: string;
      used_bytes: string;
    }>(
      `SELECT u.id, u.full_name, u.email, u.storage_quota_bytes::text,
              COALESCE((SELECT SUM(va.total_size_bytes) FROM video_assets va WHERE va.owner_id = u.id), 0)::text AS used_bytes
       FROM users u
       WHERE u.role = 'teacher'
       ORDER BY u.full_name ASC`
    ).catch(() => ({ rows: [] })),
    getCacheRedis()
      .get(todayKey)
      .catch(() => null),
  ]);

  const smtpDailyUsed = Number(smtpCountRaw ?? "0") || 0;

  return (
    <AppShell user={user} locale={locale} activePortal="admin">
      <div className="stack">
        <div className="row">
          <Link href="/admin" className="btn">
            ← {locale === "es" ? "Volver a Admin" : "Back to Admin"}
          </Link>
        </div>
        <AdminResourcesClient
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
          storageDriver={getActiveStorageDriver()}
          initialAiStatus={aiStatus}
          smtpConfigured={Boolean(env.SMTP_USER && env.SMTP_APP_PASSWORD)}
          smtpUser={env.SMTP_USER || null}
          smtpDailyUsed={smtpDailyUsed}
          smtpDailyLimit={env.SMTP_DAILY_LIMIT}
          googleOAuthConfigured={isGoogleOAuthConfigured()}
          googleConnected={
            integration
              ? {
                  accountEmail: integration.account_email,
                  rootFolderId: integration.root_folder_id,
                  rootFolderName: integration.root_folder_name,
                }
              : null
          }
          googleStatusParam={params.google || null}
          interactiveResources={interactiveResources}
          courses={coursesRes.rows}
          lessons={lessonsRes.rows}
          initialVideoJobs={videoJobsRes.rows.map((j) => ({
            ...j,
            created_at: j.created_at.toISOString(),
          }))}
          teacherQuotas={teacherQuotasRes.rows}
        />
      </div>
    </AppShell>
  );
}
