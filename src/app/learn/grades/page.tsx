import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDateTime, formatNumber, getLocale, getMessages, translateStatus } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.learn.grades };
}

export default async function StudentGradesPage() {
  const user = await requireUser();
  const locale = await getLocale(user.preferredLocale);
  const isEs = locale === "es";
  const m = getMessages(locale);
  const tz = user.timeZone ?? "UTC";

  const [enrollmentsRes, submissionsRes] = await Promise.all([
    query<{
      enrollment_id: string;
      course_id: string;
      title_es: string;
      title_en: string;
      progress_pct: string;
      final_grade_pct: string | null;
      passing_grade_pct: string;
      status: string;
      assessment_time_multiplier: string;
      assessment_untimed: boolean;
    }>(
      `SELECT e.id AS enrollment_id, c.id AS course_id, c.title_es, c.title_en,
              e.progress_pct::text, e.final_grade_pct::text, c.passing_grade_pct::text,
              e.status, e.assessment_time_multiplier::text, e.assessment_untimed
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.student_id = $1 AND e.status <> 'dropped'
       ORDER BY e.enrolled_at DESC`,
      [user.id]
    ),
    query<{
      id: string;
      course_id: string;
      course_title_es: string;
      course_title_en: string;
      title_es: string;
      title_en: string;
      assessment_type: "graded" | "practice";
      attempt_no: number;
      final_score_pct: string | null;
      passed: boolean | null;
      teacher_feedback: string | null;
      submitted_at: Date;
      graded_at: Date | null;
    }>(
      `SELECT s.id, c.id AS course_id, c.title_es AS course_title_es, c.title_en AS course_title_en,
              a.title_es, a.title_en, a.assessment_type, s.attempt_no,
              s.final_score_pct::text, s.passed, s.teacher_feedback, s.submitted_at, s.graded_at
       FROM assessment_submissions s
       JOIN assessments a ON a.id = s.assessment_id
       JOIN courses c ON c.id = a.course_id
       WHERE s.student_id = $1
       ORDER BY s.submitted_at DESC
       LIMIT 100`,
      [user.id]
    ),
  ]);

  return (
    <AppShell user={user} locale={locale} activePortal="learn">
      <div className="stack">
        <div className="row">
          <Link href="/learn" className="btn">
            ← {m.learn.myLearning}
          </Link>
          <Link href="/learn/certificates" className="btn">
            {m.learn.certificates}
          </Link>
        </div>

        <section className="card stack">
          <h1 style={{ marginBottom: 0 }}>{m.learn.grades}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {isEs
              ? "Resumen de progreso por curso, umbral de aprobación (70/100 en Convocatoria MEP) y retroalimentación docente."
              : "Summary of course progress, passing threshold (70/100 for MEP cohort prep), and instructor feedback."}
          </p>
        </section>

        <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="course-grades-cap">
          <table>
            <caption id="course-grades-cap">
              {isEs ? "Resumen de calificaciones por curso" : "Course Grades & Progress Summary"}
            </caption>
            <thead>
              <tr>
                <th scope="col">{isEs ? "Curso" : "Course"}</th>
                <th scope="col">{isEs ? "Estado" : "Status"}</th>
                <th scope="col">{isEs ? "Progreso" : "Progress"}</th>
                <th scope="col">{isEs ? "Nota final" : "Final Grade"}</th>
                <th scope="col">{isEs ? "Mínimo" : "Passing"}</th>
                <th scope="col">{isEs ? "Acceso" : "Open"}</th>
              </tr>
            </thead>
            <tbody>
              {enrollmentsRes.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="hint">
                    {isEs ? "Sin inscripciones activas." : "No active enrollments."}
                  </td>
                </tr>
              ) : (
                enrollmentsRes.rows.map((row) => (
                  <tr key={row.enrollment_id}>
                    <td>
                      <strong>{isEs ? row.title_es : row.title_en}</strong>
                      {(row.assessment_untimed || Number(row.assessment_time_multiplier) > 1) && (
                        <div className="hint">
                          {row.assessment_untimed
                            ? isEs
                              ? "Evaluaciones sin límite de tiempo (WCAG 2.2.1)"
                              : "Untimed assessments (WCAG 2.2.1)"
                            : isEs
                            ? `Tiempo extendido ${row.assessment_time_multiplier}× (WCAG 2.2.1)`
                            : `Extended time ${row.assessment_time_multiplier}× (WCAG 2.2.1)`}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${row.status === "completed" ? "badge-success" : ""}`}>
                        {translateStatus(row.status, locale)}
                      </span>
                    </td>
                    <td>{formatNumber(Number(row.progress_pct), locale)}%</td>
                    <td>
                      {row.final_grade_pct !== null
                        ? `${formatNumber(Number(row.final_grade_pct), locale)}%`
                        : "—"}
                    </td>
                    <td>{formatNumber(Number(row.passing_grade_pct), locale)}%</td>
                    <td>
                      <Link href={`/learn/courses/${row.course_id}`} className="btn">
                        {isEs ? "Abrir" : "Open"}
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="sub-grades-cap">
          <table>
            <caption id="sub-grades-cap">
              {isEs ? "Historial de entregas de evaluaciones" : "Assessment Submission History"}
            </caption>
            <thead>
              <tr>
                <th scope="col">{isEs ? "Evaluación" : "Assessment"}</th>
                <th scope="col">{isEs ? "Curso" : "Course"}</th>
                <th scope="col">{isEs ? "Intento" : "Attempt"}</th>
                <th scope="col">{isEs ? "Calificación" : "Score"}</th>
                <th scope="col">{isEs ? "Retroalimentación" : "Feedback"}</th>
                <th scope="col">{isEs ? "Fecha" : "Submitted"}</th>
              </tr>
            </thead>
            <tbody>
              {submissionsRes.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="hint">
                    {isEs ? "Aún no has enviado evaluaciones." : "No assessment submissions yet."}
                  </td>
                </tr>
              ) : (
                submissionsRes.rows.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <strong>{isEs ? sub.title_es : sub.title_en}</strong>
                      <div className="hint">
                        {sub.assessment_type === "practice"
                          ? isEs
                            ? "Práctica"
                            : "Practice"
                          : isEs
                          ? "Calificada"
                          : "Graded"}
                      </div>
                    </td>
                    <td>{isEs ? sub.course_title_es : sub.course_title_en}</td>
                    <td>#{sub.attempt_no}</td>
                    <td>
                      {sub.final_score_pct !== null ? (
                        <span className={`badge ${sub.passed ? "badge-success" : "badge-warning"}`}>
                          {formatNumber(Number(sub.final_score_pct), locale)}%{" "}
                          {sub.passed
                            ? isEs
                              ? "(Aprobado)"
                              : "(Passed)"
                            : isEs
                            ? "(En repaso)"
                            : "(In review)"}
                        </span>
                      ) : (
                        <span className="badge badge-warning">
                          {isEs ? "Pendiente de revisión docente" : "Pending instructor review"}
                        </span>
                      )}
                    </td>
                    <td>{sub.teacher_feedback || "—"}</td>
                    <td>{formatDateTime(sub.submitted_at, locale, tz)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
