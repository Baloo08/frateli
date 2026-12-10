"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { translateStatus, type Locale } from "@/i18n/format";

interface AssignedTeacher {
  id: string;
  fullName: string;
  email: string;
  isPrimary: boolean;
}

interface CourseRow {
  id: string;
  slug: string;
  title_es: string;
  title_en: string;
  status: string;
  content_locale: "es" | "en";
  passing_grade_pct: string;
  teachers: AssignedTeacher[];
  active_enrollments: number;
  missing_vtt_count: number;
}

interface UserOption {
  id: string;
  full_name: string;
  email: string;
}

interface EnrollmentRow {
  id: string;
  student_id: string;
  status: string;
  progress_pct: string;
  final_grade_pct: string | null;
  full_name: string;
  email: string;
}

export function AdminCoursesClient({
  initialCourses,
  teachers,
  students = [],
  locale,
}: {
  initialCourses: CourseRow[];
  teachers: UserOption[];
  students?: UserOption[];
  locale: Locale;
}) {
  const router = useRouter();
  const isEs = locale === "es";

  const [titleEs, setTitleEs] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [slug, setSlug] = useState("");
  const [descriptionEs, setDescriptionEs] = useState("");
  const [descriptionEn, setDescriptionEn] = useState("");
  const [contentLocale, setContentLocale] = useState<"es" | "en">("es");
  const [passingGradePct, setPassingGradePct] = useState<number>(70);
  const [publishNow, setPublishNow] = useState<boolean>(true);
  const [teacherId, setTeacherId] = useState(teachers[0]?.id || "");
  const [assignSelections, setAssignSelections] = useState<Record<string, string>>({});

  // Reject / Return-to-draft modal
  const rejectDialogRef = useRef<HTMLDialogElement | null>(null);
  const [rejectCourse, setRejectCourse] = useState<CourseRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Publish confirmation modal when missing_vtt_count > 0
  const publishWarnDialogRef = useRef<HTMLDialogElement | null>(null);
  const [publishWarnCourse, setPublishWarnCourse] = useState<CourseRow | null>(null);

  // Enrollments modal
  const enrollDialogRef = useRef<HTMLDialogElement | null>(null);
  const [enrollCourse, setEnrollCourse] = useState<CourseRow | null>(null);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState(students[0]?.id || "");
  const [enrollLoading, setEnrollLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [publishWarnError, setPublishWarnError] = useState<string | null>(null);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const slugify = (text: string) =>
        text
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      const normalizedSlug =
        slug.trim() ||
        slugify(titleEs) ||
        slugify(titleEn) ||
        `curso-${Date.now().toString(36)}`;

      const res = await fetch("/api/admin/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: normalizedSlug,
          titleEs,
          titleEn: titleEn || titleEs,
          descriptionEs,
          descriptionEn: descriptionEn || descriptionEs,
          contentLocale,
          passingGradePct,
          teacherId: teacherId || undefined,
          publishNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (isEs ? "No se pudo crear el curso." : "Failed to create course."));
        return;
      }
      setTitleEs("");
      setTitleEn("");
      setSlug("");
      setDescriptionEs("");
      setDescriptionEn("");
      setPassingGradePct(70);
      setStatusMsg(isEs ? "Curso creado correctamente." : "Course created successfully.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function patchCourse(
    payload: Record<string, unknown>,
    successText?: string,
    onError?: (msg: string) => void
  ) {
    setBusy(true);
    if (!onError) setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/courses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || !data) {
        const msg =
          data?.error ||
          (isEs ? "No se pudo actualizar el curso." : "Course update failed.");
        if (onError) onError(msg);
        else setError(msg);
        return false;
      }
      if (successText) setStatusMsg(successText);
      router.refresh();
      return true;
    } catch {
      const msg = isEs
        ? "Error de conexión al actualizar el curso. Intenta de nuevo."
        : "Network error while updating course. Please try again.";
      if (onError) onError(msg);
      else setError(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function requestPublish(course: CourseRow) {
    if (course.missing_vtt_count > 0) {
      setPublishWarnCourse(course);
      setPublishWarnError(null);
      publishWarnDialogRef.current?.showModal();
      return;
    }
    void patchCourse(
      { courseId: course.id, status: "published" },
      isEs ? "Curso publicado." : "Course published."
    );
  }

  function openRejectDialog(course: CourseRow) {
    setRejectCourse(course);
    setRejectReason("");
    setRejectError(null);
    rejectDialogRef.current?.showModal();
  }

  async function submitReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectCourse) return;
    if (rejectReason.trim().length < 5) {
      setRejectError(
        isEs
          ? "Ingresa notas de revisión de al menos 5 caracteres (sin contar espacios)."
          : "Enter review notes of at least 5 non-whitespace characters."
      );
      return;
    }
    setRejectError(null);
    const ok = await patchCourse(
      { courseId: rejectCourse.id, status: "draft", reason: rejectReason.trim() },
      isEs ? "Curso devuelto a borrador con retroalimentación." : "Course returned to draft with notes.",
      setRejectError
    );
    if (ok) {
      setRejectError(null);
      rejectDialogRef.current?.close();
      setRejectCourse(null);
    }
  }

  async function openEnrollmentsModal(course: CourseRow) {
    setEnrollCourse(course);
    setEnrollLoading(true);
    setEnrollError(null);
    setEnrollments([]);
    enrollDialogRef.current?.showModal();
    try {
      const res = await fetch(`/api/admin/courses/${course.id}/enrollments`);
      const data = (await res.json().catch(() => null)) as {
        enrollments?: EnrollmentRow[];
        error?: string;
      } | null;
      if (res.ok && data) {
        setEnrollments(data.enrollments || []);
      } else {
        setEnrollError(
          data?.error ||
            (isEs
              ? "No se pudieron cargar las inscripciones."
              : "Failed to load enrollments.")
        );
      }
    } catch {
      setEnrollError(
        isEs
          ? "Error de conexión al cargar las inscripciones."
          : "Network error while loading enrollments."
      );
    } finally {
      setEnrollLoading(false);
    }
  }

  async function handleEnrollStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollCourse || !selectedStudentId) return;
    setEnrollLoading(true);
    setEnrollError(null);
    try {
      const res = await fetch(`/api/admin/courses/${enrollCourse.id}/enrollments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: selectedStudentId }),
      });
      if (res.ok) {
        const listRes = await fetch(`/api/admin/courses/${enrollCourse.id}/enrollments`);
        const listData = (await listRes.json().catch(() => null)) as {
          enrollments?: EnrollmentRow[];
          error?: string;
        } | null;
        if (listRes.ok && listData) {
          setEnrollments(listData.enrollments || []);
        } else {
          setEnrollError(
            listData?.error ||
              (isEs
                ? "Estudiante inscrito, pero falló la actualización de la lista."
                : "Student enrolled, but refreshing the list failed.")
          );
        }
        router.refresh();
      } else {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setEnrollError(
          err?.error ||
            (isEs ? "No se pudo inscribir al estudiante." : "Failed to enroll student.")
        );
      }
    } catch {
      setEnrollError(
        isEs
          ? "Error de conexión al inscribir al estudiante."
          : "Network error while enrolling student."
      );
    } finally {
      setEnrollLoading(false);
    }
  }

  async function handleDropStudent(studentId: string) {
    if (!enrollCourse) return;
    setEnrollLoading(true);
    setEnrollError(null);
    try {
      const res = await fetch(
        `/api/admin/courses/${enrollCourse.id}/enrollments?studentId=${encodeURIComponent(studentId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        const listRes = await fetch(`/api/admin/courses/${enrollCourse.id}/enrollments`);
        const listData = (await listRes.json().catch(() => null)) as {
          enrollments?: EnrollmentRow[];
          error?: string;
        } | null;
        if (listRes.ok && listData) {
          setEnrollments(listData.enrollments || []);
        } else {
          setEnrollError(
            listData?.error ||
              (isEs
                ? "Estudiante retirado, pero falló la actualización de la lista."
                : "Student dropped, but refreshing the list failed.")
          );
        }
        router.refresh();
      } else {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setEnrollError(
          err?.error ||
            (isEs ? "No se pudo retirar al estudiante." : "Failed to drop student.")
        );
      }
    } catch {
      setEnrollError(
        isEs
          ? "Error de conexión al retirar al estudiante."
          : "Network error while dropping student."
      );
    } finally {
      setEnrollLoading(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="stack" style={{ gap: "6px" }}>
          <h1 style={{ margin: 0 }}>{isEs ? "Habilitación y Gestión de Cursos" : "Course Governance"}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {isEs
              ? "Crea cursos, asigna docentes, revisa subtítulos WCAG 1.2.2 y administra inscripciones."
              : "Create courses, assign instructors, review WCAG 1.2.2 captions, and manage enrollments."}
          </p>
        </div>
        <div aria-live="polite">
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {statusMsg && <div className="alert alert-success">{statusMsg}</div>}
        </div>
        <form onSubmit={handleCreate} className="grid-2">
          <div className="field">
            <label htmlFor="c-tes">{isEs ? "Título (Español)" : "Title (Spanish)"}</label>
            <input id="c-tes" required value={titleEs} onChange={(e) => setTitleEs(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-ten">{isEs ? "Título (Inglés)" : "Title (English)"}</label>
            <input id="c-ten" required value={titleEn} onChange={(e) => setTitleEn(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-slug">Slug URL</label>
            <input id="c-slug" placeholder="ej-curso-marketing" value={slug} onChange={(e) => setSlug(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-teacher">{isEs ? "Docente asignado" : "Assigned instructor"}</label>
            <select id="c-teacher" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">{isEs ? "Sin asignar aún" : "Unassigned"}</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name} ({t.email})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="c-pass">{isEs ? "Nota mínima aprobatoria (%)" : "Passing grade (%)"}</label>
            <input
              id="c-pass"
              type="number"
              min={1}
              max={100}
              required
              value={passingGradePct}
              onChange={(e) => setPassingGradePct(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="c-locale">{isEs ? "Idioma principal del contenido" : "Primary content language"}</label>
            <select
              id="c-locale"
              value={contentLocale}
              onChange={(e) => setContentLocale(e.target.value as "es" | "en")}
            >
              <option value="es">{isEs ? "Español (es)" : "Spanish (es)"}</option>
              <option value="en">{isEs ? "Inglés (en)" : "English (en)"}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="c-des">{isEs ? "Descripción (ES)" : "Description (ES)"}</label>
            <textarea id="c-des" required value={descriptionEs} onChange={(e) => setDescriptionEs(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-den">{isEs ? "Descripción (EN)" : "Description (EN)"}</label>
            <textarea id="c-den" required value={descriptionEn} onChange={(e) => setDescriptionEn(e.target.value)} />
          </div>
          <div className="row" style={{ gridColumn: "1 / -1", justifyContent: "space-between" }}>
            <label className="choice-row">
              <input
                id="c-pub"
                type="checkbox"
                checked={publishNow}
                onChange={(e) => setPublishNow(e.target.checked)}
              />
              <span>{isEs ? "Publicar inmediatamente" : "Publish immediately"}</span>
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy
                ? isEs
                  ? "Creando..."
                  : "Creating..."
                : isEs
                ? "Crear curso"
                : "Create course"}
            </button>
          </div>
        </form>
      </section>

      <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="courses-cap">
        <table>
          <caption id="courses-cap">{isEs ? "Cursos registrados" : "Courses"}</caption>
          <thead>
            <tr>
              <th scope="col">{isEs ? "Curso" : "Course"}</th>
              <th scope="col">{isEs ? "Estado y A11y" : "Status & A11y"}</th>
              <th scope="col">{isEs ? "Docentes asignados" : "Assigned Instructors"}</th>
              <th scope="col">{isEs ? "Inscritos" : "Enrollments"}</th>
              <th scope="col">{isEs ? "Acciones" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {initialCourses.map((c) => {
              const unassignedTeachers = teachers.filter(
                (t) => !c.teachers.some((ct) => ct.id === t.id)
              );
              const selectedAssign = assignSelections[c.id] ?? unassignedTeachers[0]?.id ?? "";

              return (
                <tr key={c.id}>
                  <td>
                    <strong>{isEs ? c.title_es : c.title_en}</strong>
                    <div className="hint">
                      {c.slug} · {c.content_locale.toUpperCase()} · {c.passing_grade_pct}%
                    </div>
                  </td>
                  <td>
                    <div className="stack" style={{ gap: "6px" }}>
                      <span
                        className={`badge ${
                          c.status === "published"
                            ? "badge-success"
                            : c.status === "pending_review"
                            ? "badge-warning"
                            : ""
                        }`}
                      >
                        {translateStatus(c.status, locale)}
                      </span>
                      {c.missing_vtt_count > 0 && (
                        <span className="badge badge-warning">
                          {isEs
                            ? `WCAG 1.2.2: ${c.missing_vtt_count} video(s) sin .vtt`
                            : `WCAG 1.2.2: ${c.missing_vtt_count} video(s) missing .vtt`}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="stack" style={{ gap: "8px" }}>
                      {c.teachers.length === 0 ? (
                        <span className="hint">{isEs ? "Sin docente" : "No instructor"}</span>
                      ) : (
                        c.teachers.map((ct) => (
                          <div key={ct.id} className="row" style={{ gap: "6px" }}>
                            <span>
                              {ct.fullName}
                              {ct.isPrimary && (
                                <>
                                  {" "}
                                  <span className="badge badge-info">
                                    {isEs ? "Principal" : "Primary"}
                                  </span>
                                </>
                              )}
                            </span>
                            {!ct.isPrimary && (
                              <button
                                type="button"
                                className="btn"
                                disabled={busy}
                                onClick={() =>
                                  patchCourse({ courseId: c.id, setPrimaryTeacherId: ct.id })
                                }
                              >
                                {isEs ? "Hacer principal" : "Make primary"}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              aria-label={
                                isEs ? `Quitar a ${ct.fullName}` : `Remove ${ct.fullName}`
                              }
                              onClick={() =>
                                patchCourse({ courseId: c.id, removeTeacherId: ct.id })
                              }
                            >
                              {isEs ? "Quitar" : "Remove"}
                            </button>
                          </div>
                        ))
                      )}
                      {unassignedTeachers.length > 0 && (
                        <div className="row" style={{ gap: "6px" }}>
                          <label htmlFor={`assign-${c.id}`} className="visually-hidden">
                            {isEs ? "Asignar docente" : "Assign instructor"}
                          </label>
                          <select
                            id={`assign-${c.id}`}
                            style={{
                              minHeight: "44px",
                              maxWidth: "100%",
                              flex: "1 1 160px",
                              minWidth: 0,
                              fontSize: "1rem",
                              padding: "8px 10px",
                              borderRadius: "8px",
                              border: "1.5px solid var(--border-strong)",
                              background: "var(--bg-surface)",
                              color: "var(--text-primary)",
                            }}
                            value={selectedAssign}
                            onChange={(e) =>
                              setAssignSelections((prev) => ({
                                ...prev,
                                [c.id]: e.target.value,
                              }))
                            }
                          >
                            {unassignedTeachers.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.full_name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy || !selectedAssign}
                            onClick={() =>
                              patchCourse(
                                { courseId: c.id, assignTeacherId: selectedAssign },
                                isEs ? "Docente asignado." : "Instructor assigned."
                              )
                            }
                          >
                            {isEs ? "Asignar" : "Assign"}
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void openEnrollmentsModal(c)}
                    >
                      {isEs
                        ? `Estudiantes (${c.active_enrollments})`
                        : `Students (${c.active_enrollments})`}
                    </button>
                  </td>
                  <td>
                    <div className="row">
                      <Link href={`/teach/courses/${c.id}`} className="btn">
                        {isEs ? "Editar contenido" : "Edit content"}
                      </Link>
                      {c.status === "pending_review" ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => requestPublish(c)}
                          >
                            {isEs ? "Aprobar y publicar" : "Approve & Publish"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={busy}
                            onClick={() => openRejectDialog(c)}
                          >
                            {isEs ? "Devolver a borrador" : "Return to Draft"}
                          </button>
                        </>
                      ) : c.status !== "published" ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() => requestPublish(c)}
                        >
                          {isEs ? "Habilitar" : "Publish"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            patchCourse(
                              { courseId: c.id, status: "archived" },
                              isEs ? "Curso archivado." : "Course archived."
                            )
                          }
                        >
                          {isEs ? "Archivar" : "Archive"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Reject / Return to draft dialog */}
      <dialog ref={rejectDialogRef} aria-labelledby="reject-course-title" onClose={() => setRejectError(null)}>
        <form onSubmit={submitReject} className="stack">
          <h2 id="reject-course-title" style={{ margin: 0 }}>
            {isEs ? "Devolver curso a borrador" : "Return course to draft"}
          </h2>
          {rejectCourse && (
            <p className="hint" style={{ margin: 0 }}>
              {isEs ? rejectCourse.title_es : rejectCourse.title_en}
            </p>
          )}
          {rejectError && (
            <div className="alert alert-error" role="alert">
              {rejectError}
            </div>
          )}
          <div className="field">
            <label htmlFor="reject-reason">
              {isEs ? "Notas de revisión para el docente (mín. 5 caracteres)" : "Review notes for instructor (min 5 chars)"}
            </label>
            <textarea
              id="reject-reason"
              required
              minLength={5}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              onClick={() => rejectDialogRef.current?.close()}
            >
              {isEs ? "Cancelar" : "Cancel"}
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy}>
              {isEs ? "Confirmar devolución" : "Confirm return to draft"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Pre-publish WCAG 1.2.2 VTT warning dialog */}
      <dialog ref={publishWarnDialogRef} aria-labelledby="pub-warn-title" onClose={() => setPublishWarnError(null)}>
        <div className="stack">
          <h2 id="pub-warn-title" style={{ margin: 0 }}>
            {isEs ? "Advertencia de accesibilidad (WCAG 1.2.2)" : "Accessibility Warning (WCAG 1.2.2)"}
          </h2>
          {publishWarnCourse && (
            <div className="alert alert-guide">
              {isEs
                ? `Este curso tiene ${publishWarnCourse.missing_vtt_count} lección(es) de video sin subtítulos .vtt. Se recomienda subir subtítulos en /teach antes de publicar, o puedes confirmar la publicación ahora.`
                : `This course has ${publishWarnCourse.missing_vtt_count} video lesson(s) without .vtt captions. Uploading captions in /teach is recommended before publishing, or you can confirm publishing anyway.`}
            </div>
          )}
          {publishWarnError && (
            <div className="alert alert-error" role="alert">
              {publishWarnError}
            </div>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              onClick={() => publishWarnDialogRef.current?.close()}
            >
              {isEs ? "Cancelar" : "Cancel"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !publishWarnCourse}
              onClick={async () => {
                if (!publishWarnCourse) return;
                setPublishWarnError(null);
                const ok = await patchCourse(
                  { courseId: publishWarnCourse.id, status: "published" },
                  isEs ? "Curso publicado." : "Course published.",
                  setPublishWarnError
                );
                if (ok) {
                  setPublishWarnError(null);
                  publishWarnDialogRef.current?.close();
                }
              }}
            >
              {isEs ? "Publicar de todas formas" : "Publish anyway"}
            </button>
          </div>
        </div>
      </dialog>

      {/* Course Enrollments Management Dialog */}
      <dialog ref={enrollDialogRef} aria-labelledby="enroll-modal-title" onClose={() => setEnrollError(null)}>
        <div className="stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 id="enroll-modal-title" style={{ margin: 0 }}>
              {isEs ? "Inscripciones del curso" : "Course Enrollments"}
            </h2>
            <button
              type="button"
              className="btn"
              onClick={() => enrollDialogRef.current?.close()}
            >
              {isEs ? "Cerrar" : "Close"}
            </button>
          </div>
          {enrollCourse && (
            <p className="hint" style={{ margin: 0 }}>
              {isEs ? enrollCourse.title_es : enrollCourse.title_en}
            </p>
          )}
          {enrollError && (
            <div className="alert alert-error" role="alert">
              {enrollError}
            </div>
          )}

          {students.length > 0 && (
            <form onSubmit={handleEnrollStudent} className="row">
              <label htmlFor="enroll-student-sel" className="visually-hidden">
                {isEs ? "Seleccionar estudiante" : "Select student"}
              </label>
              <select
                id="enroll-student-sel"
                style={{
                  flex: "1 1 200px",
                  minWidth: 0,
                  maxWidth: "100%",
                  minHeight: "44px",
                  fontSize: "1rem",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1.5px solid var(--border-strong)",
                  background: "var(--bg-surface)",
                  color: "var(--text-primary)",
                }}
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name} ({st.email})
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary" disabled={enrollLoading}>
                {isEs ? "Inscribir estudiante" : "Enroll student"}
              </button>
            </form>
          )}

          {enrollLoading ? (
            <p className="hint">{isEs ? "Cargando..." : "Loading..."}</p>
          ) : enrollments.length === 0 ? (
            <p className="hint">{isEs ? "Sin estudiantes inscritos." : "No enrolled students."}</p>
          ) : (
            <div className="table-wrapper" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">{isEs ? "Estudiante" : "Student"}</th>
                    <th scope="col">{isEs ? "Estado" : "Status"}</th>
                    <th scope="col">{isEs ? "Progreso" : "Progress"}</th>
                    <th scope="col">{isEs ? "Acción" : "Action"}</th>
                  </tr>
                </thead>
                <tbody>
                  {enrollments.map((enr) => (
                    <tr key={enr.id}>
                      <td>
                        <strong>{enr.full_name}</strong>
                        <div className="hint">{enr.email}</div>
                      </td>
                      <td>
                        <span className="badge">{translateStatus(enr.status, locale)}</span>
                      </td>
                      <td>
                        {enr.progress_pct}%
                        {enr.final_grade_pct !== null && ` (${enr.final_grade_pct}%)`}
                      </td>
                      <td>
                        {enr.status !== "dropped" && (
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={enrollLoading}
                            onClick={() => void handleDropStudent(enr.student_id)}
                          >
                            {isEs ? "Retirar" : "Drop"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
