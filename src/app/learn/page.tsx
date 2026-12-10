import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatNumber, getLocale, getMessages, translateStatus } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.learn.title };
}

export default async function LearnHomePage() {
  const user = await requireUser();
  const locale = await getLocale(user.preferredLocale);
  const isEs = locale === "es";
  const m = getMessages(locale);

  const [enrollmentsRes, certsRes] = await Promise.all([
    query<{
      enrollment_id: string;
      course_id: string;
      title_es: string;
      title_en: string;
      description_es: string;
      description_en: string;
      progress_pct: string;
      final_grade_pct: string | null;
      status: string;
      has_nous: boolean;
    }>(
      `SELECT e.id AS enrollment_id, c.id AS course_id, c.title_es, c.title_en,
              c.description_es, c.description_en,
              e.progress_pct::text, e.final_grade_pct::text, e.status,
              EXISTS (
                SELECT 1 FROM modules mod
                WHERE mod.course_id = c.id AND mod.nous_enabled = true
              ) AS has_nous
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.student_id = $1 AND e.status <> 'dropped'
       ORDER BY e.enrolled_at DESC`,
      [user.id]
    ),
    query<{
      id: string;
      verification_code: string;
      course_title_es: string;
      course_title_en: string;
      issued_at: Date;
    }>(
      `SELECT cert.id, cert.verification_code, c.title_es AS course_title_es, c.title_en AS course_title_en, cert.issued_at
       FROM certificates cert
       JOIN courses c ON c.id = cert.course_id
       WHERE cert.student_id = $1 AND cert.revoked_at IS NULL
       ORDER BY cert.issued_at DESC`,
      [user.id]
    ),
  ]);

  return (
    <AppShell user={user} locale={locale} activePortal="learn">
      <div className="stack">
        <section className="card stack">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <div className="stack" style={{ gap: "6px" }}>
              <span className="badge badge-info" style={{ alignSelf: "flex-start" }}>
                {isEs ? "Convocatoria 01-2027 · Estudio sereno" : "Cohort 01-2027 · Calm Study"}
              </span>
              <h1 style={{ marginBottom: 0 }}>{m.learn.title}</h1>
              <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
                {isEs
                  ? "Avanza a tu ritmo por cada etapa Nous, revisa tus simulacros con calma y consulta tus notas o certificados cuando lo necesites."
                  : "Move steadily through each Nous stage, review your practice simulations calmly, and check your grades or certificates anytime."}
              </p>
            </div>
            <div className="row">
              <Link href="/catalog" className="btn">
                {m.nav.catalog}
              </Link>
              <Link href="/playbook" className="btn">
                {m.nav.playbook}
              </Link>
              <Link href="/learn/grades" className="btn">
                {m.learn.grades}
              </Link>
              <Link href="/learn/certificates" className="btn btn-primary">
                {`${m.learn.certificates} (${certsRes.rows.length})`}
              </Link>
            </div>
          </div>
        </section>

        <section className="stack">
          <h2 style={{ marginBottom: 0 }}>
            {isEs ? "Mis cursos inscritos" : "My Enrolled Courses"}
          </h2>
          {enrollmentsRes.rows.length === 0 ? (
            <div className="card-calm stack">
              <p className="prose" style={{ margin: 0 }}>
                {isEs
                  ? "Aún no tienes cursos inscritos. Puedes explorar la oferta académica o iniciar tu matrícula."
                  : "You are not enrolled in any courses yet. Browse the catalog or begin enrollment."}
              </p>
              <div className="row">
                <Link href="/catalog" className="btn btn-primary">
                  {isEs ? "Explorar catálogo" : "Browse catalog"}
                </Link>
                <Link href="/checkout" className="btn">
                  {m.nav.checkout}
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid-2">
              {enrollmentsRes.rows.map((e) => {
                const progressVal = Number(e.progress_pct);
                return (
                  <article key={e.enrollment_id} className="card stack">
                    <div className="stack" style={{ gap: "8px" }}>
                      <div className="row" style={{ gap: "8px" }}>
                        <span className={`badge ${e.status === "completed" ? "badge-success" : ""}`}>
                          {translateStatus(e.status, locale)}
                        </span>
                        {e.has_nous && (
                          <span className="badge badge-info">
                            {isEs ? "Enfoque Nous · 6 etapas" : "Nous Approach · 6 Stages"}
                          </span>
                        )}
                      </div>
                      <h3 style={{ margin: 0 }}>{isEs ? e.title_es : e.title_en}</h3>
                      <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                        {isEs ? e.description_es : e.description_en}
                      </p>
                    </div>

                    <div className="stack" style={{ gap: "6px" }}>
                      <label htmlFor={`prog-${e.enrollment_id}`} className="hint">
                        {isEs
                          ? `Progreso: ${formatNumber(progressVal, locale)}%`
                          : `Progress: ${formatNumber(progressVal, locale)}%`}
                        {e.final_grade_pct !== null &&
                          ` · ${isEs ? "Nota" : "Grade"}: ${formatNumber(Number(e.final_grade_pct), locale)}%`}
                      </label>
                      <div
                        className="nous-axis-bar"
                        role="progressbar"
                        id={`prog-${e.enrollment_id}`}
                        aria-valuenow={progressVal}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={isEs ? e.title_es : e.title_en}
                      >
                        <div className="nous-axis-fill" style={{ width: `${progressVal}%` }} />
                      </div>
                    </div>

                    <div className="row">
                      <Link href={`/learn/courses/${e.course_id}`} className="btn btn-primary">
                        {isEs ? "Continuar estudio" : "Continue course"}
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
