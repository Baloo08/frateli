import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { CheckoutForm, type CheckoutCourseItem } from "@/components/CheckoutForm";
import { InstitutionalDisclaimer } from "@/components/LegalDisclaimers";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.nav.checkout };
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>;
}) {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  const sp = await searchParams;

  const coursesRes = await query<{
    id: string;
    slug: string;
    title_es: string;
    title_en: string;
    description_es: string;
    description_en: string;
    passing_grade_pct: string;
  }>(
    `SELECT id, slug, title_es, title_en, description_es, description_en, passing_grade_pct::text
     FROM courses
     WHERE status = 'published'
     ORDER BY
       CASE slug
         WHEN 'historia-y-valores-mep' THEN 0
         WHEN 'taller-espanol-mep' THEN 1
         ELSE 2
       END,
       created_at DESC`
  ).catch(() => ({ rows: [] }));

  const enrolledIds = new Set<string>();
  if (user) {
    const enrRes = await query<{ course_id: string }>(
      `SELECT course_id FROM enrollments WHERE student_id = $1 AND status <> 'dropped'`,
      [user.id]
    ).catch(() => ({ rows: [] }));
    enrRes.rows.forEach((r) => enrolledIds.add(r.course_id));
  }

  const courses: CheckoutCourseItem[] = coursesRes.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    titleEs: r.title_es,
    titleEn: r.title_en,
    descriptionEs: r.description_es,
    descriptionEn: r.description_en,
    passingGradePct: r.passing_grade_pct,
    alreadyEnrolled: enrolledIds.has(r.id),
  }));

  const requestedCourseId = sp.course?.trim();
  let initialSelectedCourseIds: string[] = [];

  if (requestedCourseId && courses.some((c) => c.id === requestedCourseId)) {
    initialSelectedCourseIds = [requestedCourseId];
  } else {
    const bundleIds = courses
      .filter((c) => c.slug === "historia-y-valores-mep" || c.slug === "taller-espanol-mep")
      .map((c) => c.id);
    if (bundleIds.length > 0) {
      initialSelectedCourseIds = bundleIds;
    } else if (courses.length > 0) {
      initialSelectedCourseIds = [courses[0].id];
    }
  }

  return (
    <AppShell user={user} locale={locale} activePortal="checkout">
      <div className="stack" style={{ maxWidth: "760px", margin: "0 auto", gap: "20px" }}>
        <section className="card stack">
          <div>
            <span className="badge">Convocatoria 01-2027 · Ley N.° 8968</span>
          </div>
          <h1 style={{ marginBottom: 0 }}>{m.checkout.title}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {m.checkout.subtitle}
          </p>
        </section>

        <CheckoutForm
          locale={locale}
          courses={courses}
          initialSelectedCourseIds={initialSelectedCourseIds}
          currentUser={
            user
              ? {
                  id: user.id,
                  fullName: user.fullName,
                  email: user.email,
                }
              : null
          }
        />

        <InstitutionalDisclaimer locale={locale} />
      </div>
    </AppShell>
  );
}
