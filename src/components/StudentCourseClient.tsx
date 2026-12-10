"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatDateTime, formatNumber, type Locale } from "@/i18n/format";
import type { InteractiveResourceRecord } from "@/lib/interactive-resources";
import { NapkinVisualDiagram, type VisualAidView } from "./NapkinVisualDiagram";
import { InteractiveHtmlPlayer } from "./InteractiveHtmlPlayer";

interface AssessmentItem {
  id: string;
  lesson_id: string | null;
  assessment_type: "graded" | "practice";
  title_es: string;
  title_en: string;
  passing_score_pct: string;
  time_limit_min?: number | null;
  max_attempts?: number;
  attemptsUsed?: number;
  questions: {
    id: string;
    question_type: string;
    prompt_es: string;
    prompt_en: string;
    options_json: { es?: string[]; en?: string[] };
  }[];
}

export function StudentCourseClient({
  course,
  enrollment,
  modules,
  lessons,
  activeLesson,
  assessments,
  calendarEvents,
  locale,
  timeZone = "UTC",
}: {
  course: { id: string; title_es: string; title_en: string; passing_grade_pct: string };
  enrollment: {
    id: string;
    progress_pct: string;
    final_grade_pct: string | null;
    status: string;
    assessment_time_multiplier?: string;
    assessment_untimed?: boolean;
  } | null;
  modules: { id: string; title_es: string; title_en: string }[];
  lessons: {
    id: string;
    module_id: string;
    lesson_type: string;
    title_es: string;
    title_en: string;
    completed: boolean;
    interactiveCount?: number;
  }[];
  activeLesson: {
    id: string;
    title: string;
    contentLocale: "es" | "en";
    contentFallbackLocale?: "es" | "en";
    supportFallbackLocale?: "es" | "en";
    htmlContent: string;
    supportHtml: string;
    visualAids: VisualAidView[];
    interactiveResources?: InteractiveResourceRecord[];
    videoUrl: string | null;
    vttUrl: string | null;
    resources: { id: string; title: string; href: string; external: boolean }[];
    completed: boolean;
    watchedSec?: number;
    lastPositionSec?: number;
  } | null;
  assessments: AssessmentItem[];
  calendarEvents: { id: string; title: string; starts_at: string; meet_link: string | null }[];
  locale: Locale;
  timeZone?: string;
}) {
  const router = useRouter();
  const isEs = locale === "es";
  const isPreviewer = !enrollment;

  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [practiceFeedback, setPracticeFeedback] = useState<
    Record<string, { correct: boolean; explanationEs: string | null; explanationEn: string | null }>
  >({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Video tracking refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReportedAtRef = useRef<number>(0);

  // WCAG 2.2.1 timer state per assessment
  const [timers, setTimers] = useState<Record<string, number>>({});
  const [clockHidden, setClockHidden] = useState<Record<string, boolean>>({});
  const [timerAnnouncement, setTimerAnnouncement] = useState<string | null>(null);

  // WCAG 3.3.4 Pre-submit review dialog
  const reviewDialogRef = useRef<HTMLDialogElement | null>(null);
  const [reviewAssessment, setReviewAssessment] = useState<AssessmentItem | null>(null);

  useEffect(() => {
    const activeIds = Object.keys(timers).filter((id) => timers[id] > 0);
    if (activeIds.length === 0) return;

    const interval = window.setInterval(() => {
      setTimers((prev) => {
        const next = { ...prev };
        for (const id of Object.keys(next)) {
          if (next[id] > 0) {
            next[id] -= 1;
            if (next[id] === 300) {
              setTimerAnnouncement(
                isEs ? "Quedan 5 minutos en tu evaluación." : "5 minutes remaining in your assessment."
              );
            } else if (next[id] === 60) {
              setTimerAnnouncement(
                isEs ? "Queda 1 minuto en tu evaluación." : "1 minute remaining in your assessment."
              );
            } else if (next[id] === 0) {
              setTimerAnnouncement(
                isEs ? "El tiempo sugerido ha finalizado." : "The suggested time limit has ended."
              );
            }
          }
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [timers, isEs]);

  async function reportVideoProgress(currentTime: number, isCompleted: boolean) {
    if (!activeLesson || isPreviewer) return;
    const sec = Math.max(0, Math.round(currentTime));
    try {
      await fetch("/api/learn/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          lessonId: activeLesson.id,
          watchedSec: sec,
          lastPositionSec: sec,
          isCompleted,
        }),
      });
      if (isCompleted) router.refresh();
    } catch {
      // Non-fatal telemetry failure
    }
  }

  async function markComplete() {
    if (!activeLesson || isPreviewer) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const currentPos = Math.round(videoRef.current?.currentTime ?? activeLesson.lastPositionSec ?? 0);
      const res = await fetch("/api/learn/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          lessonId: activeLesson.id,
          watchedSec: currentPos,
          lastPositionSec: currentPos,
          isCompleted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Error");
        return;
      }
      if (data.certificate) {
        setStatusMsg(
          isEs
            ? `¡Curso completado! Certificado emitido: ${data.certificate.verification_code}`
            : `Course completed! Certificate issued: ${data.certificate.verification_code}`
        );
      } else {
        setStatusMsg(isEs ? "Lección marcada como completada." : "Lesson marked complete.");
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function handleAssessmentSubmitClick(ass: AssessmentItem) {
    if (isPreviewer) return;
    if (ass.assessment_type === "graded") {
      setReviewAssessment(ass);
      reviewDialogRef.current?.showModal();
      return;
    }
    void submitQuiz(ass.id);
  }

  async function submitQuiz(assessmentId: string) {
    if (isPreviewer) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/learn/assessments/${assessmentId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Error");
        return;
      }
      if (data.itemFeedback) {
        setPracticeFeedback((prev) => ({ ...prev, ...data.itemFeedback }));
      }
      setStatusMsg(
        data.pendingManualReview
          ? isEs
            ? "Evaluación enviada para calificación docente."
            : "Assessment submitted for teacher grading."
          : data.assessmentType === "practice"
          ? isEs
            ? `Práctica completada: ${formatNumber(Number(data.finalScorePct), locale)}% de aciertos. Revisa las explicaciones abajo.`
            : `Practice completed: ${formatNumber(Number(data.finalScorePct), locale)}% score. Review explanations below.`
          : isEs
          ? `Nota obtenida: ${formatNumber(Number(data.finalScorePct), locale)}% (${data.passed ? "Aprobado" : "No aprobado"})`
          : `Score: ${formatNumber(Number(data.finalScorePct), locale)}% (${data.passed ? "Passed" : "Not passed"})`
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function toggleMultiChoice(questionId: string, idx: number, checked: boolean) {
    const existing = Array.isArray(answers[questionId])
      ? (answers[questionId] as number[])
      : [];
    const next = checked
      ? Array.from(new Set([...existing, idx]))
      : existing.filter((v) => v !== idx);
    setAnswers({ ...answers, [questionId]: next });
  }

  function formatCountdown(totalSec: number): string {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  const visibleAssessments = assessments.filter(
    (a) => !a.lesson_id || a.lesson_id === activeLesson?.id
  );

  return (
    <div className="stack">
      <section className="card row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <h1>{isEs ? course.title_es : course.title_en}</h1>
          {enrollment && (
            <p className="hint" style={{ margin: 0 }}>
              {isEs
                ? `Progreso: ${formatNumber(Number(enrollment.progress_pct), locale)}%`
                : `Progress: ${formatNumber(Number(enrollment.progress_pct), locale)}%`}
              {enrollment.final_grade_pct !== null &&
                ` · ${isEs ? "Nota actual" : "Current grade"}: ${formatNumber(Number(enrollment.final_grade_pct), locale)}%`}
            </p>
          )}
        </div>
        <div className="row">
          <Link href={`/learn/courses/${course.id}/interactions`} className="btn">
            {isEs ? "Foro y Mensajes" : "Q&A & Messages"}
          </Link>
          {enrollment?.status === "completed" && (
            <Link href="/learn/certificates" className="btn btn-primary">
              {isEs ? "Descargar certificado" : "Download certificate"}
            </Link>
          )}
        </div>
      </section>

      {isPreviewer && (
        <div className="alert" role="status">
          <strong>{isEs ? "Modo vista previa docente/admin:" : "Instructor/Admin preview mode:"}</strong>{" "}
          {isEs
            ? "Estás viendo el curso sin inscripción de estudiante. Completar lecciones y enviar evaluaciones está deshabilitado."
            : "You are viewing this course without a student enrollment. Lesson completion and assessment submission are disabled."}
        </div>
      )}

      <div aria-live="polite">
        {statusMsg && <div className="alert alert-success">{statusMsg}</div>}
        {errorMsg && <div className="alert alert-error" role="alert">{errorMsg}</div>}
        {timerAnnouncement && <div className="visually-hidden">{timerAnnouncement}</div>}
      </div>

      <div className="course-layout">
        <aside className="card stack" aria-label={isEs ? "Temario del curso" : "Course syllabus"}>
          <h2>{isEs ? "Contenido" : "Syllabus"}</h2>
          {modules.map((m) => (
            <div key={m.id}>
              <h3 style={{ fontSize: "1rem", marginBottom: "6px" }}>{isEs ? m.title_es : m.title_en}</h3>
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
                {lessons
                  .filter((l) => l.module_id === m.id)
                  .map((l) => (
                    <li key={l.id}>
                      <Link
                        href={`/learn/courses/${course.id}?lessonId=${l.id}`}
                        className="nav-link"
                        aria-current={activeLesson?.id === l.id ? "page" : undefined}
                        style={{ justifyContent: "space-between", width: "100%" }}
                      >
                        <span>
                          {isEs ? l.title_es : l.title_en}
                          {(l.interactiveCount ?? 0) > 0 && (
                            <span
                              className="badge badge-info"
                              style={{ marginLeft: "6px" }}
                            >
                              {isEs ? "Interactivo" : "Interactive"}
                            </span>
                          )}
                        </span>
                        <span>{l.completed ? "✓" : ""}</span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}

          {calendarEvents.length > 0 && (
            <div>
              <h3 style={{ fontSize: "1rem" }}>{isEs ? "Sesiones en vivo" : "Live Sessions"}</h3>
              <ul style={{ paddingLeft: "18px" }}>
                {calendarEvents.map((ev) => (
                  <li key={ev.id}>
                    {ev.title} ({formatDateTime(ev.starts_at, locale, timeZone)})
                    {ev.meet_link && (
                      <> — <a href={ev.meet_link} target="_blank" rel="noreferrer">Meet</a></>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        <div className="stack">
          {activeLesson ? (
            <article className="card stack">
              <h2>{activeLesson.title}</h2>

              {activeLesson.videoUrl && (
                <video
                  ref={videoRef}
                  controls
                  preload="metadata"
                  style={{ width: "100%", borderRadius: "8px", background: "#000" }}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    const resume = activeLesson.lastPositionSec ?? 0;
                    if (resume > 0 && Number.isFinite(el.duration) && resume < el.duration) {
                      el.currentTime = resume;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const now = Date.now();
                    if (now - lastReportedAtRef.current >= 10_000) {
                      lastReportedAtRef.current = now;
                      void reportVideoProgress(e.currentTarget.currentTime, false);
                    }
                  }}
                  onPause={(e) => {
                    void reportVideoProgress(e.currentTarget.currentTime, false);
                  }}
                  onEnded={(e) => {
                    void reportVideoProgress(e.currentTarget.duration || e.currentTarget.currentTime, true);
                  }}
                >
                  <source src={activeLesson.videoUrl} />
                  {activeLesson.vttUrl && (
                    <track
                      src={activeLesson.vttUrl}
                      kind="captions"
                      srcLang={activeLesson.contentLocale}
                      label={activeLesson.contentLocale === "es" ? "Español" : "English"}
                      default
                    />
                  )}
                </video>
              )}

              {activeLesson.htmlContent && (
                <div
                  className="prose"
                  lang={activeLesson.contentFallbackLocale}
                  dangerouslySetInnerHTML={{ __html: activeLesson.htmlContent }}
                />
              )}

              {(activeLesson.supportHtml || activeLesson.visualAids.length > 0) && (
                <section
                  className="card stack"
                  style={{ background: "var(--bg-muted)" }}
                  aria-label={isEs ? "Material de apoyo visual" : "Visual study support"}
                >
                  <h3>{isEs ? "Guía de Apoyo y Esquemas Visuales" : "Study Guide & Visual Diagrams"}</h3>
                  {activeLesson.supportHtml && (
                    <div
                      className="prose"
                      lang={activeLesson.supportFallbackLocale}
                      dangerouslySetInnerHTML={{ __html: activeLesson.supportHtml }}
                    />
                  )}
                  {activeLesson.visualAids.length > 0 && (
                    <div className="stack">
                      {activeLesson.visualAids.map((aid) => (
                        <NapkinVisualDiagram key={aid.id} aid={aid} locale={locale} />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {activeLesson.resources.length > 0 && (
                <section>
                  <h3>{isEs ? "Materiales descargables" : "Downloadable Resources"}</h3>
                  <ul>
                    {activeLesson.resources.map((r) => (
                      <li key={r.id}>
                        <a href={r.href} target="_blank" rel="noreferrer">
                          {r.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {activeLesson.interactiveResources && activeLesson.interactiveResources.length > 0 && (
                <section
                  className="stack"
                  aria-label={
                    isEs
                      ? "Simulaciones y minijuegos interactivos"
                      : "Interactive Simulations & Minigames"
                  }
                >
                  <h3>
                    {isEs
                      ? "Simulaciones y Minijuegos Interactivos"
                      : "Interactive Simulations & Minigames"}
                  </h3>
                  {activeLesson.interactiveResources.map((item) => (
                    <InteractiveHtmlPlayer
                      key={item.id}
                      title={isEs ? item.title_es : item.title_en}
                      description={isEs ? item.description_es : item.description_en}
                      instructions={isEs ? item.instructions_es : item.instructions_en}
                      kind={item.resource_kind}
                      htmlContent={item.html_content}
                      lang={locale}
                    />
                  ))}
                </section>
              )}

              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || activeLesson.completed || isPreviewer}
                  onClick={markComplete}
                >
                  {activeLesson.completed
                    ? isEs
                      ? "Lección completada ✓"
                      : "Lesson completed ✓"
                    : isEs
                    ? "Marcar lección completada"
                    : "Mark lesson complete"}
                </button>
              </div>
            </article>
          ) : (
            <div className="card">
              <p>{isEs ? "Este curso aún no tiene lecciones publicadas." : "No published lessons yet."}</p>
            </div>
          )}

          {visibleAssessments.map((ass) => {
            const untimed = Boolean(enrollment?.assessment_untimed);
            const multiplier = Number(enrollment?.assessment_time_multiplier ?? 1);
            const effectiveMinutes =
              ass.time_limit_min && ass.time_limit_min > 0
                ? Math.round(ass.time_limit_min * (Number.isFinite(multiplier) ? multiplier : 1))
                : 0;
            const remainingSec = timers[ass.id];
            const isClockHidden = Boolean(clockHidden[ass.id]);

            return (
              <section key={ass.id} className="card stack">
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0 }}>{isEs ? ass.title_es : ass.title_en}</h2>
                  <div className="row" style={{ gap: "8px" }}>
                    <span className={`badge ${ass.assessment_type === "practice" ? "badge-success" : ""}`}>
                      {ass.assessment_type === "practice"
                        ? isEs
                          ? "Práctica interactiva"
                          : "Interactive Practice"
                        : isEs
                        ? "Evaluación calificada"
                        : "Graded Assessment"}
                    </span>
                    {effectiveMinutes > 0 && untimed && (
                      <span className="badge badge-info">
                        {isEs ? "Sin límite de tiempo (WCAG 2.2.1)" : "Untimed (WCAG 2.2.1)"}
                      </span>
                    )}
                    {effectiveMinutes > 0 && !untimed && multiplier > 1 && (
                      <span className="badge badge-info">
                        {multiplier}× {isEs ? "Tiempo extendido" : "Extended time"}
                      </span>
                    )}
                  </div>
                </div>

                {ass.assessment_type === "graded" && (
                  <p className="hint" style={{ margin: 0 }}>
                    {isEs
                      ? `Nota mínima para aprobar: ${ass.passing_score_pct}%`
                      : `Passing score: ${ass.passing_score_pct}%`}
                    {typeof ass.max_attempts === "number" &&
                      ` · ${isEs ? "Intentos" : "Attempts"}: ${ass.attemptsUsed ?? 0}/${ass.max_attempts}`}
                  </p>
                )}

                {effectiveMinutes > 0 && !untimed && (
                  <div className="alert row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <div>
                      <strong>{isEs ? "Tiempo sugerido:" : "Suggested time:"}</strong>{" "}
                      {remainingSec !== undefined ? (
                        isClockHidden ? (
                          <span>{isEs ? "Reloj oculto" : "Clock hidden"}</span>
                        ) : (
                          <code>{formatCountdown(remainingSec)}</code>
                        )
                      ) : (
                        <span>
                          {effectiveMinutes} {isEs ? "minutos" : "minutes"}
                        </span>
                      )}
                    </div>
                    <div className="row">
                      {remainingSec === undefined && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setTimers((prev) => ({
                              ...prev,
                              [ass.id]: effectiveMinutes * 60,
                            }))
                          }
                        >
                          {isEs ? "Iniciar temporizador" : "Start timer"}
                        </button>
                      )}
                      {remainingSec !== undefined && (
                        <button
                          type="button"
                          className="btn"
                          aria-pressed={isClockHidden}
                          onClick={() =>
                            setClockHidden((prev) => ({
                              ...prev,
                              [ass.id]: !isClockHidden,
                            }))
                          }
                        >
                          {isClockHidden
                            ? isEs
                              ? "Mostrar reloj"
                              : "Show clock"
                            : isEs
                            ? "Ocultar reloj"
                            : "Hide clock"}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {ass.questions.map((q, qIdx) => {
                  const opts = (isEs ? q.options_json.es : q.options_json.en) || q.options_json.es || [];
                  const fb = practiceFeedback[q.id];
                  const selectedMulti = Array.isArray(answers[q.id])
                    ? (answers[q.id] as number[])
                    : [];

                  return (
                    <fieldset
                      key={q.id}
                      style={{ border: "1px solid var(--border-subtle)", borderRadius: "8px", padding: "12px" }}
                    >
                      <legend style={{ fontWeight: 700 }}>
                        {qIdx + 1}. {isEs ? q.prompt_es : q.prompt_en || q.prompt_es}
                      </legend>
                      {q.question_type === "short_answer" ? (
                        <div className="field" style={{ marginBottom: 0 }}>
                          <label htmlFor={`q-${q.id}`} className="visually-hidden">
                            {isEs ? `Respuesta ${qIdx + 1}` : `Answer ${qIdx + 1}`}
                          </label>
                          <textarea
                            id={`q-${q.id}`}
                            name={`q-${q.id}`}
                            style={{ width: "100%", minHeight: "80px" }}
                            value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
                            onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                          />
                        </div>
                      ) : q.question_type === "multi_choice" ? (
                        <div className="stack" style={{ gap: "8px" }}>
                          {opts.map((opt, idx) => (
                            <label key={idx} className="row" style={{ cursor: "pointer", minHeight: "44px" }}>
                              <input
                                type="checkbox"
                                name={`q-${q.id}`}
                                checked={selectedMulti.includes(idx)}
                                onChange={(e) => toggleMultiChoice(q.id, idx, e.target.checked)}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="stack" style={{ gap: "8px" }}>
                          {opts.map((opt, idx) => (
                            <label key={idx} className="row" style={{ cursor: "pointer", minHeight: "44px" }}>
                              <input
                                type="radio"
                                name={`q-${q.id}`}
                                checked={answers[q.id] === idx}
                                onChange={() => setAnswers({ ...answers, [q.id]: idx })}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      {fb && (
                        <div
                          className={`alert ${fb.correct ? "alert-success" : "alert-error"}`}
                          style={{ marginTop: "10px" }}
                        >
                          <strong>
                            {fb.correct
                              ? isEs
                                ? "✓ Correcto"
                                : "✓ Correct"
                              : isEs
                              ? "✗ Revisa este punto"
                              : "✗ Review this item"}
                          </strong>
                          {(isEs ? fb.explanationEs : fb.explanationEn) && (
                            <p style={{ margin: "4px 0 0" }}>
                              {isEs ? fb.explanationEs : fb.explanationEn}
                            </p>
                          )}
                        </div>
                      )}
                    </fieldset>
                  );
                })}
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || isPreviewer}
                    onClick={() => handleAssessmentSubmitClick(ass)}
                  >
                    {ass.assessment_type === "practice"
                      ? isEs
                        ? "Comprobar práctica"
                        : "Check practice"
                      : isEs
                      ? "Enviar evaluación"
                      : "Submit assessment"}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* WCAG 3.3.4 Pre-submit Review Confirmation Dialog */}
      <dialog ref={reviewDialogRef} aria-labelledby="review-submit-title">
        <div className="stack">
          <h2 id="review-submit-title" style={{ margin: 0 }}>
            {isEs ? "Confirmar entrega (WCAG 3.3.4)" : "Review & Confirm Submission (WCAG 3.3.4)"}
          </h2>
          {reviewAssessment && (
            <>
              <p style={{ margin: 0 }}>
                <strong>{isEs ? reviewAssessment.title_es : reviewAssessment.title_en}</strong>
              </p>
              {(() => {
                const answeredCount = reviewAssessment.questions.filter((q) => {
                  const val = answers[q.id];
                  if (Array.isArray(val)) return val.length > 0;
                  if (typeof val === "string") return val.trim().length > 0;
                  return val !== undefined && val !== null;
                }).length;
                const total = reviewAssessment.questions.length;
                return (
                  <div className="alert">
                    {isEs
                      ? `${answeredCount} de ${total} preguntas respondidas.`
                      : `${answeredCount} of ${total} questions answered.`}
                    {answeredCount < total && (
                      <div className="hint" style={{ marginTop: "4px" }}>
                        {isEs
                          ? "Aún tienes preguntas sin responder. Puedes volver a revisarlas antes de enviar."
                          : "You still have unanswered questions. You can go back to review them before submitting."}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              onClick={() => reviewDialogRef.current?.close()}
            >
              {isEs ? "Volver a revisar" : "Back to questions"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !reviewAssessment}
              onClick={async () => {
                if (!reviewAssessment) return;
                const id = reviewAssessment.id;
                reviewDialogRef.current?.close();
                await submitQuiz(id);
              }}
            >
              {isEs ? "Confirmar entrega" : "Confirm & Submit"}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
