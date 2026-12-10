import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDateTime, formatNumber, getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.learn.certificates };
}

export default async function StudentCertificatesPage() {
  const user = await requireUser();
  const locale = await getLocale(user.preferredLocale);
  const isEs = locale === "es";
  const m = getMessages(locale);

  const certsRes = await query<{
    id: string;
    verification_code: string;
    metadata_snapshot: {
      course_title_es: string;
      course_title_en: string;
      final_grade_pct: number;
    };
    issued_at: Date;
    revoked_at: Date | null;
  }>(
    `SELECT id, verification_code, metadata_snapshot, issued_at, revoked_at
     FROM certificates WHERE student_id = $1 ORDER BY issued_at DESC`,
    [user.id]
  );

  return (
    <AppShell user={user} locale={locale} activePortal="learn">
      <div className="stack">
        <div className="row">
          <Link href="/learn" className="btn">
            ← {m.learn.myLearning}
          </Link>
          <Link href="/learn/grades" className="btn">
            {m.learn.grades}
          </Link>
        </div>

        <section className="card stack">
          <h1 style={{ marginBottom: 0 }}>
            {isEs ? "Mis Certificados y Notas Finales" : "My Certificates & Final Grades"}
          </h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {isEs
              ? "Certificados internos de finalización emitidos por Frateli Campus Virtual (no sustituyen títulos oficiales del MEP)."
              : "Internal completion certificates issued by Frateli Virtual Campus (not a substitute for official MEP diplomas)."}
          </p>
        </section>

        {certsRes.rows.length === 0 ? (
          <div className="card-calm stack">
            <p className="prose" style={{ margin: 0 }}>
              {isEs
                ? "Completa el 100 % de las lecciones y aprueba las evaluaciones de un curso para emitir tu certificado PDF automáticamente."
                : "Complete 100% of lessons and pass course assessments to automatically issue your PDF certificate."}
            </p>
            <div>
              <Link href="/learn" className="btn btn-primary">
                {isEs ? "Volver a mis cursos" : "Back to my courses"}
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid-2">
            {certsRes.rows.map((cert) => (
              <article key={cert.id} className="card stack">
                <div className="stack" style={{ gap: "8px" }}>
                  <div className="row" style={{ gap: "8px" }}>
                    <span className="badge badge-success">
                      {isEs
                        ? `Nota final: ${formatNumber(cert.metadata_snapshot.final_grade_pct, locale)}%`
                        : `Final grade: ${formatNumber(cert.metadata_snapshot.final_grade_pct, locale)}%`}
                    </span>
                    {cert.revoked_at && (
                      <span className="badge badge-warning">
                        {isEs ? "Revocado" : "Revoked"}
                      </span>
                    )}
                  </div>
                  <h2 style={{ margin: 0 }}>
                    {isEs
                      ? cert.metadata_snapshot.course_title_es
                      : cert.metadata_snapshot.course_title_en}
                  </h2>
                  <p className="hint" style={{ margin: 0 }}>
                    {isEs ? "Código:" : "Code:"} <code>{cert.verification_code}</code> ·{" "}
                    {formatDateTime(cert.issued_at, locale, user.timeZone ?? "UTC")}
                  </p>
                </div>
                <div className="row">
                  <a href={`/api/learn/certificates/${cert.id}/pdf`} className="btn btn-primary">
                    {isEs ? "Descargar certificado PDF" : "Download PDF certificate"}
                  </a>
                  <Link href={`/verify/${cert.verification_code}`} className="btn">
                    {isEs ? "Ver verificación pública" : "Public verification"}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
