"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDateTime, formatNumber, getMessages, type Locale } from "@/i18n/format";
import type { InteractiveResourceRecord } from "@/lib/interactive-resources";
import type {
  GuidedNotes101010,
  InterpolatedFeedback,
  InterpolatedQuestionPublic,
  PraxisWorkshopConfig,
  WorkedExampleItem,
} from "@/lib/nous";
import { NapkinVisualDiagram, type VisualAidView } from "./NapkinVisualDiagram";
import { InteractiveHtmlPlayer } from "./InteractiveHtmlPlayer";
import { NousVideoPlayer } from "./NousVideoPlayer";
import { NousSimulatorPanel, type SimulatorAssessmentItem } from "./NousSimulatorPanel";
import { NousPraxisWorkshop, type CompanionCourseInfo } from "./NousPraxisWorkshop";
import { CheckCircle2, Lock, NousStageIcon } from "./NousIcons";

export interface NousModuleMetadata {
  convocatoria?: string;
  companionCourseSlug?: string;
  mottoEs?: string;
  mottoEn?: string;
  nepsis?: {
    titleEs?: string;
    titleEn?: string;
    problemEs?: string;
    problemEn?: string;
    questionEs?: string;
    questionEn?: string;
  };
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
  companionCourse = null,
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
  modules: {
    id: string;
    title_es: string;
    title_en: string;
    nousEnabled?: boolean;
    nousMetadata?: NousModuleMetadata | null;
  }[];
  lessons: {
    id: string;
    module_id: string;
    lesson_type: string;
    title_es: string;
    title_en: string;
    completed: boolean;
    interactiveCount?: number;
    nousStage?: number | null;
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
    nousStage?: number | null;
    interpolatedQuestion?: InterpolatedQuestionPublic | null;
    interpolatedFeedback?: InterpolatedFeedback | null;
    guidedNotes?: GuidedNotes101010 | null;
    workedExamples?: WorkedExampleItem[] | null;
    praxisWorkshop?: PraxisWorkshopConfig | null;
    nousReflection?: string | null;
    praxisEssayText?: string | null;
    praxisOralChecked?: boolean;
  } | null;
  assessments: SimulatorAssessmentItem[];
  calendarEvents: { id: string; title: string; starts_at: string; meet_link: string | null }[];
  locale: Locale;
  timeZone?: string;
  companionCourse?: CompanionCourseInfo | null;
}) {
  const router = useRouter();
  const isEs = locale === "es";
  const m = getMessages(locale);
  const isPreviewer = !enrollment;

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Stage 1 Nepsis reflection
  const [nepsisReflection, setNepsisReflection] = useState<string>(
    activeLesson?.nousReflection ?? ""
  );
  const [savingReflection, setSavingReflection] = useState(false);

  // Stage 2 Video pause-gate state
  const [videoPositionSec, setVideoPositionSec] = useState<number>(
    activeLesson?.lastPositionSec ?? 0
  );
  const [videoUnlocked, setVideoUnlocked] = useState<boolean>(
    !activeLesson?.interpolatedQuestion || Boolean(activeLesson?.interpolatedFeedback)
  );

  // Stage 3 10-10-10 active tab
  const [notesTab, setNotesTab] = useState<"context" | "concepts" | "synthesis">("context");

  useEffect(() => {
    setNepsisReflection(activeLesson?.nousReflection ?? "");
    setVideoPositionSec(activeLesson?.lastPositionSec ?? 0);
    setVideoUnlocked(
      !activeLesson?.interpolatedQuestion || Boolean(activeLesson?.interpolatedFeedback)
    );
    setNotesTab("context");
  }, [
    activeLesson?.id,
    activeLesson?.nousReflection,
    activeLesson?.lastPositionSec,
    activeLesson?.interpolatedQuestion,
    activeLesson?.interpolatedFeedback,
  ]);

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

  async function saveStage1Reflection() {
    if (!activeLesson || isPreviewer) return;
    setSavingReflection(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/learn/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          lessonId: activeLesson.id,
          nousReflection: nepsisReflection,
          isCompleted: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || "Error");
        return;
      }
      setStatusMsg(
        isEs ? "Reflexión Nepsis guardada correctamente." : "Nepsis reflection saved."
      );
    } finally {
      setSavingReflection(false);
    }
  }

  async function markComplete() {
    if (!activeLesson || isPreviewer) return;
    if (activeLesson.interpolatedQuestion && !videoUnlocked) {
      setErrorMsg(m.nous.dilemmaRequired);
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const currentPos = Math.round(videoPositionSec || activeLesson.lastPositionSec || 0);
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

  const visibleAssessments = assessments.filter(
    (a) => !a.lesson_id || a.lesson_id === activeLesson?.id
  );

  const activeLessonMeta = activeLesson
    ? lessons.find((l) => l.id === activeLesson.id) ?? null
    : null;
  const activeModule = activeLessonMeta
    ? modules.find((mod) => mod.id === activeLessonMeta.module_id) ?? modules[0] ?? null
    : modules[0] ?? null;
  const activeModuleLessons = activeModule
    ? lessons.filter((l) => l.module_id === activeModule.id)
    : [];
  const isNousModule =
    Boolean(activeModule?.nousEnabled) || activeModuleLessons.some((l) => l.nousStage != null);

  const stageLabels = [
    m.nous.stage1Label,
    m.nous.stage2Label,
    m.nous.stage3Label,
    m.nous.stage4Label,
    m.nous.stage5Label,
    m.nous.stage6Label,
  ];

  const activeIndex = activeLesson
    ? lessons.findIndex((l) => l.id === activeLesson.id)
    : -1;
  const nextLesson =
    activeIndex >= 0 && activeIndex + 1 < lessons.length ? lessons[activeIndex + 1] : null;
  const dilemmaLocked = Boolean(
    activeLesson?.interpolatedQuestion && !videoUnlocked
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

      {isNousModule && activeModule && (
        <nav
          className="card stack"
          aria-label={isEs ? "Ciclo Nous de 6 etapas" : "6-Stage Nous Learning Cycle"}
          data-testid="nous-stepper-nav"
        >
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <strong style={{ fontSize: "0.9375rem" }}>
              {isEs ? activeModule.title_es : activeModule.title_en}
            </strong>
            <span className="badge badge-info">
              {isEs ? "Enfoque Nous · 6 etapas" : "Nous Approach · 6 Stages"}
            </span>
          </div>
          <div className="nous-stepper">
            {stageLabels.map((label, idx) => {
              const stageNum = idx + 1;
              const stageLesson =
                activeModuleLessons.find((l) => l.nousStage === stageNum) ??
                activeModuleLessons[idx] ??
                null;
              const isCurrent = Boolean(stageLesson && activeLesson?.id === stageLesson.id);
              const blockedByDilemma = dilemmaLocked && stageNum >= 3;

              return (
                <button
                  key={stageNum}
                  type="button"
                  className="nous-step-btn"
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!stageLesson || blockedByDilemma}
                  onClick={() => {
                    if (stageLesson && !blockedByDilemma) {
                      router.push(`/learn/courses/${course.id}?lessonId=${stageLesson.id}`);
                    }
                  }}
                >
                  <span>{label}</span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      flexShrink: 0,
                    }}
                  >
                    <NousStageIcon stage={stageNum} size={16} />
                    {stageLesson?.completed ? (
                      <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
                    ) : blockedByDilemma ? (
                      <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          {dilemmaLocked && (
            <p className="hint" style={{ margin: 0 }}>
              {m.nous.dilemmaRequired}
            </p>
          )}
        </nav>
      )}

      <div aria-live="polite">
        {statusMsg && <div className="alert alert-success">{statusMsg}</div>}
        {errorMsg && (
          <div className="alert alert-error" role="alert">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="course-layout">
        <aside className="card stack" aria-label={isEs ? "Temario del curso" : "Course syllabus"}>
          <h2>{isEs ? "Contenido" : "Syllabus"}</h2>
          {modules.map((mod) => (
            <div key={mod.id}>
              <h3 style={{ fontSize: "1rem", marginBottom: "6px" }}>
                {isEs ? mod.title_es : mod.title_en}
              </h3>
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
                {lessons
                  .filter((l) => l.module_id === mod.id)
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
                            <span className="badge badge-info" style={{ marginLeft: "6px" }}>
                              {isEs ? "Interactivo" : "Interactive"}
                            </span>
                          )}
                        </span>
                        <span>
                          {l.completed ? (
                            <CheckCircle2
                              size={16}
                              strokeWidth={2}
                              aria-label={isEs ? "Completada" : "Completed"}
                              style={{ color: "var(--success)" }}
                            />
                          ) : null}
                        </span>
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
                      <>
                        {" "}
                        —{" "}
                        <a href={ev.meet_link} target="_blank" rel="noreferrer">
                          Meet
                        </a>
                      </>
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

              {activeLesson.nousStage === 1 && activeModule?.nousMetadata?.nepsis && (
                <section className="card-calm stack" aria-label={m.nous.stage1Label}>
                  <h3 style={{ margin: 0 }}>
                    {isEs
                      ? activeModule.nousMetadata.nepsis.titleEs
                      : activeModule.nousMetadata.nepsis.titleEn}
                  </h3>
                  <p style={{ margin: 0 }}>
                    {isEs
                      ? activeModule.nousMetadata.nepsis.problemEs
                      : activeModule.nousMetadata.nepsis.problemEn}
                  </p>
                  {(activeModule.nousMetadata.nepsis.questionEs ||
                    activeModule.nousMetadata.nepsis.questionEn) && (
                    <div className="alert">
                      <strong>
                        {isEs ? "Pregunta generadora:" : "Guiding question:"}
                      </strong>{" "}
                      {isEs
                        ? activeModule.nousMetadata.nepsis.questionEs
                        : activeModule.nousMetadata.nepsis.questionEn}
                    </div>
                  )}
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor={`nepsis-reflection-${activeLesson.id}`}>
                      {isEs
                        ? "Tu intuición inicial (opcional, se guarda en tu cuaderno)"
                        : "Your initial reflection (optional, saved to your notebook)"}
                    </label>
                    <textarea
                      id={`nepsis-reflection-${activeLesson.id}`}
                      rows={3}
                      value={nepsisReflection}
                      disabled={isPreviewer}
                      onChange={(e) => setNepsisReflection(e.target.value)}
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn"
                      disabled={savingReflection || isPreviewer}
                      onClick={() => void saveStage1Reflection()}
                    >
                      {savingReflection
                        ? m.common.loading
                        : isEs
                        ? "Guardar reflexión"
                        : "Save reflection"}
                    </button>
                  </div>
                </section>
              )}

              {activeLesson.videoUrl && (
                <NousVideoPlayer
                  courseId={course.id}
                  lessonId={activeLesson.id}
                  videoUrl={activeLesson.videoUrl}
                  vttUrl={activeLesson.vttUrl}
                  contentLocale={activeLesson.contentLocale}
                  locale={locale}
                  lastPositionSec={activeLesson.lastPositionSec ?? 0}
                  isPreviewer={isPreviewer}
                  interpolatedQuestion={activeLesson.interpolatedQuestion ?? null}
                  initialFeedback={activeLesson.interpolatedFeedback ?? null}
                  onReportProgress={reportVideoProgress}
                  onPositionUpdate={setVideoPositionSec}
                  onUnlockedChange={setVideoUnlocked}
                />
              )}

              {activeLesson.htmlContent && (
                <div
                  className="prose"
                  lang={activeLesson.contentFallbackLocale}
                  dangerouslySetInnerHTML={{ __html: activeLesson.htmlContent }}
                />
              )}

              {activeLesson.guidedNotes && (
                <section
                  className="card-calm stack"
                  aria-label={m.nous.stage3Label}
                  data-testid="nous-guided-notes"
                >
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <h3 style={{ margin: 0 }}>
                      {isEs ? "Notas Guiadas 10-10-10" : "10-10-10 Guided Notes"}
                    </h3>
                    <div className="row" role="tablist" aria-label="10-10-10">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={notesTab === "context"}
                        className="nous-step-btn"
                        aria-current={notesTab === "context" ? "step" : undefined}
                        onClick={() => setNotesTab("context")}
                      >
                        {isEs ? "10 Contexto" : "10 Context"}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={notesTab === "concepts"}
                        className="nous-step-btn"
                        aria-current={notesTab === "concepts" ? "step" : undefined}
                        onClick={() => setNotesTab("concepts")}
                      >
                        {isEs ? "10 Conceptos" : "10 Concepts"}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={notesTab === "synthesis"}
                        className="nous-step-btn"
                        aria-current={notesTab === "synthesis" ? "step" : undefined}
                        onClick={() => setNotesTab("synthesis")}
                      >
                        {isEs ? "10 Síntesis" : "10 Synthesis"}
                      </button>
                    </div>
                  </div>

                  {notesTab === "context" && (
                    <ol style={{ margin: 0, paddingLeft: "20px" }} className="stack">
                      {(isEs
                        ? activeLesson.guidedNotes.context10.es
                        : activeLesson.guidedNotes.context10.en
                      ).map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ol>
                  )}

                  {notesTab === "concepts" && (
                    <div className="grid-2">
                      {activeLesson.guidedNotes.concepts10.map((c, i) => (
                        <div key={i} className="card stack" style={{ gap: "6px" }}>
                          <strong>
                            {i + 1}. {isEs ? c.termEs : c.termEn}
                          </strong>
                          <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                            {isEs ? c.defEs : c.defEn}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {notesTab === "synthesis" && (
                    <ol style={{ margin: 0, paddingLeft: "20px" }} className="stack">
                      {(isEs
                        ? activeLesson.guidedNotes.synthesis10.es
                        : activeLesson.guidedNotes.synthesis10.en
                      ).map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ol>
                  )}
                </section>
              )}

              {activeLesson.workedExamples && activeLesson.workedExamples.length > 0 && (
                <section
                  className="stack"
                  aria-label={m.nous.stage4Label}
                  data-testid="nous-worked-examples"
                >
                  {activeLesson.workedExamples.map((ex) => (
                    <article key={ex.id} className="card stack">
                      <h3 style={{ margin: 0 }}>{isEs ? ex.titleEs : ex.titleEn}</h3>
                      <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                        {isEs ? ex.contextEs : ex.contextEn}
                      </p>
                      <div className="alert">
                        <strong>{isEs ? "Pregunta:" : "Prompt:"}</strong>{" "}
                        {isEs ? ex.questionEs : ex.questionEn}
                      </div>
                      <ol style={{ margin: 0, paddingLeft: "20px" }} className="stack">
                        {ex.steps.map((step, sIdx) => (
                          <li key={sIdx}>
                            <strong>{isEs ? step.titleEs : step.titleEn}:</strong>{" "}
                            <span>{isEs ? step.detailEs : step.detailEn}</span>
                          </li>
                        ))}
                      </ol>
                      <div className="alert alert-success">
                        {isEs ? ex.conclusionEs : ex.conclusionEn}
                      </div>
                    </article>
                  ))}
                </section>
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

              {activeLesson.praxisWorkshop && (
                <NousPraxisWorkshop
                  courseId={course.id}
                  lessonId={activeLesson.id}
                  locale={locale}
                  isPreviewer={isPreviewer}
                  isCompleted={activeLesson.completed}
                  praxis={activeLesson.praxisWorkshop}
                  initialReflection={activeLesson.nousReflection}
                  initialEssayText={activeLesson.praxisEssayText}
                  initialOralChecked={activeLesson.praxisOralChecked}
                  companionCourse={companionCourse}
                  onStatusMsg={setStatusMsg}
                  onErrorMsg={setErrorMsg}
                />
              )}

              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                {!activeLesson.praxisWorkshop ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || activeLesson.completed || isPreviewer || dilemmaLocked}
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
                ) : (
                  <span />
                )}

                {nextLesson && (
                  <button
                    type="button"
                    className="btn"
                    disabled={dilemmaLocked}
                    onClick={() => {
                      if (!dilemmaLocked) {
                        router.push(`/learn/courses/${course.id}?lessonId=${nextLesson.id}`);
                      }
                    }}
                  >
                    {isEs ? "Siguiente etapa →" : "Next stage →"}
                  </button>
                )}
              </div>
            </article>
          ) : (
            <div className="card">
              <p>{isEs ? "Este curso aún no tiene lecciones publicadas." : "No published lessons yet."}</p>
            </div>
          )}

          {visibleAssessments.length > 0 && (
            <NousSimulatorPanel
              assessments={visibleAssessments}
              enrollment={enrollment}
              locale={locale}
              isPreviewer={isPreviewer}
              busy={busy}
              setBusy={setBusy}
              onStatusMsg={setStatusMsg}
              onErrorMsg={setErrorMsg}
            />
          )}
        </div>
      </div>
    </div>
  );
}
