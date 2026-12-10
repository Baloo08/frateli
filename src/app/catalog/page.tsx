import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { formatNumber, getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { EnrollButton } from "@/components/EnrollButton";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.nav.catalog };
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; contentLocale?: string }>;
}) {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const isEs = locale === "es";
  const sp = await searchParams;

  const q = sp.q?.trim() || "";
  const contentLocale =
    sp.contentLocale === "es" || sp.contentLocale === "en" ? sp.contentLocale : "all";

  const conditions: string[] = [`status = 'published'`];
  const params: unknown[] = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(
      `(title_es ILIKE $${params.length} OR title_en ILIKE $${params.length} OR description_es ILIKE $${params.length} OR description_en ILIKE $${params.length})`
    );
  }
  if (contentLocale !== "all") {
    params.push(contentLocale);
    conditions.push(`content_locale = $${params.length}`);
  }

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
     WHERE ${conditions.join(" AND ")}
     ORDER BY
       CASE slug
         WHEN 'historia-y-valores-mep' THEN 0
         WHEN 'taller-espanol-mep' THEN 1
         ELSE 2
       END,
       created_at DESC`,
    params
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
      <div className="stack">
        <section className="card stack">
          <h1>{isEs ? "Catálogo de Cursos" : "Course Catalog"}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {isEs
              ? "Explora los cursos habilitados, filtra por idioma de contenido e inscríbete para comenzar."
              : "Browse published courses, filter by content language, and enroll to start learning."}
          </p>

          <form method="GET" action="/catalog" className="grid-3">
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="cat-q">{isEs ? "Buscar cursos" : "Search courses"}</label>
              <input
                id="cat-q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder={isEs ? "Título o palabra clave..." : "Title or keyword..."}
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="cat-lang">{isEs ? "Idioma del contenido" : "Content language"}</label>
              <select id="cat-lang" name="contentLocale" defaultValue={contentLocale}>
                <option value="all">{isEs ? "Todos" : "All"}</option>
                <option value="es">{isEs ? "Español (ES)" : "Spanish (ES)"}</option>
                <option value="en">{isEs ? "Inglés (EN)" : "English (EN)"}</option>
              </select>
            </div>

            <div className="row" style={{ alignItems: "flex-end", gap: "8px" }}>
              <button type="submit" className="btn btn-primary">
                {isEs ? "Filtrar" : "Filter"}
              </button>
              {(q || contentLocale !== "all") && (
                <Link href="/catalog" className="btn">
                  {isEs ? "Limpiar" : "Reset"}
                </Link>
              )}
            </div>
          </form>
        </section>

        {coursesRes.rows.length === 0 ? (
          <div className="card">
            <p style={{ margin: 0 }}>
              {isEs
                ? "No se encontraron cursos publicados con esos criterios."
                : "No published courses matched your filters."}
            </p>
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
                      {isEs
                        ? `Nota mínima: ${formatNumber(Number(course.passing_grade_pct), locale)}%`
                        : `Passing grade: ${formatNumber(Number(course.passing_grade_pct), locale)}%`}
                    </span>
                    <span className="badge">{course.content_locale.toUpperCase()}</span>
                  </div>
                  <h2 style={{ margin: 0 }}>{title}</h2>
                  <p style={{ color: "var(--text-secondary)", margin: 0 }}>{desc}</p>
                  <div className="row" style={{ marginTop: "auto" }}>
                    {isEnrolled ? (
                      <Link href={`/learn/courses/${course.id}`} className="btn btn-primary">
                        {isEs ? "Ir al curso" : "Open course"}
                      </Link>
                    ) : user ? (
                      <EnrollButton courseId={course.id} locale={locale} />
                    ) : (
                      <>
                        <Link
                          href={`/checkout?course=${course.id}`}
                          className="btn btn-primary"
                        >
                          {isEs ? "Inscribirme ahora" : "Enroll now"}
                        </Link>
                        <Link
                          href={`/login?returnTo=/learn/courses/${course.id}`}
                          className="btn"
                        >
                          {isEs ? "Iniciar sesión e inscribirme" : "Sign in & enroll"}
                        </Link>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
