import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser, getDefaultPortalPath } from "@/lib/auth";
import { formatNumber, getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { EnrollButton } from "@/components/EnrollButton";
import { InstitutionalDisclaimer } from "@/components/LegalDisclaimers";
import { ArrowRight, Award, BookOpen, FileText, NousStageIcon } from "@/components/NousIcons";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.brand };
}

const NOUS_STAGES_SUMMARY = [
  {
    step: 1,
    esTitle: "Anclaje Nepsis",
    esDesc: "Situación problema real y pregunta generadora para despertar criterio antes de memorizar.",
    enTitle: "Nepsis Anchor",
    enDesc: "Real-world situation and guiding question to spark inquiry before memorization.",
  },
  {
    step: 2,
    esTitle: "Micro-cápsula",
    esDesc: "Video breve (4–7 min) con pausa activa obligatoria mediante un mini-dilema de 4 opciones.",
    enTitle: "Micro-capsule",
    enDesc: "Focused 4–7 min video with an active reflection pause and 4-option mini-dilemma.",
  },
  {
    step: 3,
    esTitle: "Notas Guiadas 10-10-10",
    esDesc: "Contexto histórico, diez conceptos clave y síntesis en diez líneas con apoyo visual.",
    enTitle: "10-10-10 Guided Notes",
    enDesc: "Historical context, ten core concepts, and ten-point synthesis with visual aids.",
  },
  {
    step: 4,
    esTitle: "Ejemplos Resueltos",
    esDesc: "Dos modelos resueltos paso a paso para leer enunciados con calma y método.",
    enTitle: "Worked Examples",
    enDesc: "Two step-by-step solved examples showing how to analyze exam prompts calmly.",
  },
  {
    step: 5,
    esTitle: "Práctica y Autopsia",
    esDesc: "Simulador con umbral MEP 70/100, ejes temáticos y autopsia de trampas cognitivas.",
    enTitle: "Practice & Autopsy",
    enDesc: "Simulator with 70/100 MEP threshold, thematic axes, and distractor trap analysis.",
  },
  {
    step: 6,
    esTitle: "Praxis: Servimos educando",
    esDesc: "Reflexión personal, composición escrita (>= 200 palabras) y lectura oral guiada.",
    enTitle: "Praxis: Serving by Teaching",
    enDesc: "Personal reflection, written essay (>= 200 words), and guided oral reading.",
  },
];

export default async function HomePage() {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  const isEs = locale === "es";

  const coursesRes = await query<{
    id: string;
    slug: string;
    title_es: string;
    title_en: string;
    description_es: string;
    description_en: string;
    content_locale: "es" | "en";
    passing_grade_pct: string;
  }>(
    `SELECT id, slug, title_es, title_en, description_es, description_en, content_locale, passing_grade_pct::text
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

  return (
    <AppShell user={user} locale={locale} activePortal="catalog">
      <div className="stack" style={{ gap: "24px" }}>
        <section className="card stack" style={{ gap: "14px" }}>
          <div>
            <span className="badge">{m.landing.eyebrow}</span>
          </div>
          <h1 style={{ marginBottom: 0 }}>{m.landing.title}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {m.landing.subtitle}
          </p>
          <div className="row" style={{ marginTop: "4px" }}>
            {user ? (
              <Link href={getDefaultPortalPath(user.role)} className="btn btn-primary">
                <span>{m.landing.ctaPortal}</span>
                <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            ) : (
              <Link href="/checkout" className="btn btn-primary">
                <span>{m.landing.ctaEnroll}</span>
                <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            )}
            <Link href="/catalog" className="btn">
              <BookOpen size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>{m.landing.ctaCatalog}</span>
            </Link>
            <Link href="/playbook" className="btn">
              <FileText size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>{m.landing.ctaPlaybook}</span>
            </Link>
          </div>
        </section>

        <section className="card-calm stack" aria-labelledby="nous-cycle-heading">
          <div>
            <h2 id="nous-cycle-heading" style={{ marginTop: 0, marginBottom: "6px" }}>
              {m.landing.nousSectionTitle}
            </h2>
            <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
              {m.landing.nousSectionIntro}
            </p>
          </div>

          <div className="nous-hero-strip">
            {NOUS_STAGES_SUMMARY.map((stage) => (
              <article key={stage.step} className="nous-stage-card">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span className="nous-stage-num" aria-hidden="true">
                    {stage.step}
                  </span>
                  <span style={{ color: "var(--brand)" }} aria-hidden="true">
                    <NousStageIcon stage={stage.step} size={18} />
                  </span>
                </div>
                <h3 style={{ margin: "4px 0 2px" }}>
                  {stage.step}. {isEs ? stage.esTitle : stage.enTitle}
                </h3>
                <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.9375rem" }}>
                  {isEs ? stage.esDesc : stage.enDesc}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section className="stack" aria-labelledby="published-courses-heading">
          <h2 id="published-courses-heading" style={{ margin: 0 }}>
            {m.landing.coursesTitle}
          </h2>
          {coursesRes.rows.length === 0 ? (
            <div className="card">
              <p style={{ margin: 0 }}>{m.landing.coursesEmpty}</p>
            </div>
          ) : (
            <div className="grid-2">
              {coursesRes.rows.map((course) => {
                const title = isEs
                  ? course.title_es || course.title_en
                  : course.title_en || course.title_es;
                const desc = isEs
                  ? course.description_es || course.description_en
                  : course.description_en || course.description_es;
                const usedFallback =
                  (isEs && !course.title_es && course.title_en) ||
                  (!isEs && !course.title_en && course.title_es);
                const isEnrolled = enrolledIds.has(course.id);

                return (
                  <article
                    key={course.id}
                    lang={usedFallback ? course.content_locale : undefined}
                    className="card stack"
                  >
                    <div className="row" style={{ gap: "8px" }}>
                      <span className="badge badge-success">
                        <Award size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {isEs
                            ? `Nota mínima: ${formatNumber(Number(course.passing_grade_pct), locale)}%`
                            : `Passing grade: ${formatNumber(Number(course.passing_grade_pct), locale)}%`}
                        </span>
                      </span>
                      {(course.slug === "historia-y-valores-mep" ||
                        course.slug === "taller-espanol-mep") && (
                        <span className="badge">Convocatoria 01-2027</span>
                      )}
                    </div>
                    <div>
                      <h3 style={{ marginTop: 0, marginBottom: "6px" }}>{title}</h3>
                      <p style={{ color: "var(--text-secondary)", margin: 0 }}>{desc}</p>
                    </div>
                    <div className="row" style={{ marginTop: "auto" }}>
                      {isEnrolled ? (
                        <Link href={`/learn/courses/${course.id}`} className="btn btn-primary">
                          {m.landing.openCourse}
                        </Link>
                      ) : user ? (
                        <EnrollButton courseId={course.id} locale={locale} />
                      ) : (
                        <>
                          <Link
                            href={`/checkout?course=${course.id}`}
                            className="btn btn-primary"
                          >
                            {m.landing.enrollNow}
                          </Link>
                          <Link
                            href={`/login?returnTo=/learn/courses/${course.id}`}
                            className="btn"
                          >
                            {m.nav.login}
                          </Link>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <InstitutionalDisclaimer locale={locale} />
      </div>
    </AppShell>
  );
}
