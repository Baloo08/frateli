"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatNumber, getMessages, type Locale } from "@/i18n/format";
import {
  getTrapLabel,
  type AxisBreakdownItem,
  type PracticeItemFeedback,
} from "@/lib/nous";

export interface SimulatorQuestionItem {
  id: string;
  question_type: string;
  prompt_es: string;
  prompt_en: string;
  options_json: { es?: string[]; en?: string[] };
  thematic_axis_es?: string | null;
  thematic_axis_en?: string | null;
}

export interface SimulatorAssessmentItem {
  id: string;
  lesson_id: string | null;
  assessment_type: "graded" | "practice";
  title_es: string;
  title_en: string;
  passing_score_pct: string;
  time_limit_min?: number | null;
  max_attempts?: number;
  attemptsUsed?: number;
  questions: SimulatorQuestionItem[];
}

interface SubmissionSummary {
  assessmentType: "graded" | "practice";
  finalScorePct: number | null;
  passed: boolean | null;
  pendingManualReview: boolean;
  axisBreakdown: AxisBreakdownItem[];
}

export interface NousSimulatorPanelProps {
  assessments: SimulatorAssessmentItem[];
  enrollment: {
    id: string;
    assessment_time_multiplier?: string;
    assessment_untimed?: boolean;
  } | null;
  locale: Locale;
  isPreviewer: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onStatusMsg: (msg: string | null) => void;
  onErrorMsg: (msg: string | null) => void;
}

export function NousSimulatorPanel({
  assessments,
  enrollment,
  locale,
  isPreviewer,
  busy,
  setBusy,
  onStatusMsg,
  onErrorMsg,
}: NousSimulatorPanelProps) {
  const router = useRouter();
  const isEs = locale === "es";
  const m = getMessages(locale);

  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [practiceFeedback, setPracticeFeedback] = useState<Record<string, PracticeItemFeedback>>({});
  const [submissionSummaries, setSubmissionSummaries] = useState<Record<string, SubmissionSummary>>(
    {}
  );

  // WCAG 2.2.1 timer state per assessment
  const [timers, setTimers] = useState<Record<string, number>>({});
  const [clockHidden, setClockHidden] = useState<Record<string, boolean>>({});
  const [timerAnnouncement, setTimerAnnouncement] = useState<string | null>(null);

  // WCAG 3.3.4 Pre-submit review dialog
  const reviewDialogRef = useRef<HTMLDialogElement | null>(null);
  const [reviewAssessment, setReviewAssessment] = useState<SimulatorAssessmentItem | null>(null);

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

  function handleAssessmentSubmitClick(ass: SimulatorAssessmentItem) {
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
    onStatusMsg(null);
    onErrorMsg(null);
    try {
      const res = await fetch(`/api/learn/assessments/${assessmentId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (!res.ok) {
        onErrorMsg(data.error || "Error");
        return;
      }
      if (data.itemFeedback) {
        setPracticeFeedback((prev) => ({ ...prev, ...data.itemFeedback }));
      }
      setSubmissionSummaries((prev) => ({
        ...prev,
        [assessmentId]: {
          assessmentType: data.assessmentType,
          finalScorePct:
            data.finalScorePct !== null && data.finalScorePct !== undefined
              ? Number(data.finalScorePct)
              : null,
          passed: data.passed ?? null,
          pendingManualReview: Boolean(data.pendingManualReview),
          axisBreakdown: Array.isArray(data.axisBreakdown) ? data.axisBreakdown : [],
        },
      }));
      onStatusMsg(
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

  return (
    <>
      {timerAnnouncement && (
        <div className="visually-hidden" aria-live="polite">
          {timerAnnouncement}
        </div>
      )}

      {assessments.map((ass) => {
        const untimed = Boolean(enrollment?.assessment_untimed);
        const multiplier = Number(enrollment?.assessment_time_multiplier ?? 1);
        const effectiveMinutes =
          ass.time_limit_min && ass.time_limit_min > 0
            ? Math.round(ass.time_limit_min * (Number.isFinite(multiplier) ? multiplier : 1))
            : 0;
        const remainingSec = timers[ass.id];
        const isClockHidden = Boolean(clockHidden[ass.id]);
        const summary = submissionSummaries[ass.id];
        const hasAxes = ass.questions.some((q) => Boolean(q.thematic_axis_es || q.thematic_axis_en));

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
                {hasAxes && <span className="badge badge-info">{m.nous.mepThreshold}</span>}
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

            {summary && (
              <div
                className={`alert stack ${summary.passed ? "alert-success" : "alert-guide"}`}
                role="status"
                data-testid={`simulator-summary-${ass.id}`}
              >
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                  <strong>
                    {summary.finalScorePct !== null
                      ? isEs
                        ? `Puntaje obtenido: ${formatNumber(summary.finalScorePct, locale)} / 100`
                        : `Score achieved: ${formatNumber(summary.finalScorePct, locale)} / 100`
                      : isEs
                      ? "Entrega enviada para revisión docente"
                      : "Submission sent for instructor grading"}
                  </strong>
                  {summary.passed !== null && (
                    <span className={`badge ${summary.passed ? "badge-success" : "badge-warning"}`}>
                      {summary.passed
                        ? isEs
                          ? "Aprobado (≥ 70/100)"
                          : "Passed (≥ 70/100)"
                        : isEs
                        ? "En proceso (< 70/100)"
                        : "Needs review (< 70/100)"}
                    </span>
                  )}
                </div>

                {summary.axisBreakdown.length > 0 && (
                  <div className="stack" style={{ gap: "10px" }}>
                    <strong style={{ fontSize: "0.9375rem" }}>{m.nous.axisBreakdownTitle}</strong>
                    {summary.axisBreakdown.map((axis, idx) => (
                      <div key={idx} className="stack" style={{ gap: "4px" }}>
                        <div
                          className="row"
                          style={{ justifyContent: "space-between", fontSize: "0.9375rem" }}
                        >
                          <span>{isEs ? axis.axisEs : axis.axisEn}</span>
                          <strong>
                            {axis.correct}/{axis.total} ({axis.pct}%)
                          </strong>
                        </div>
                        <div
                          className="nous-axis-bar"
                          role="progressbar"
                          aria-valuenow={axis.pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={isEs ? axis.axisEs : axis.axisEn}
                        >
                          <div className="nous-axis-fill" style={{ width: `${axis.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {ass.questions.map((q, qIdx) => {
              const opts = (isEs ? q.options_json.es : q.options_json.en) || q.options_json.es || [];
              const fb = practiceFeedback[q.id];
              const selectedMulti = Array.isArray(answers[q.id])
                ? (answers[q.id] as number[])
                : [];
              const axisLabel = isEs ? q.thematic_axis_es : q.thematic_axis_en;
              const autopsyEntries = fb?.distractorAutopsy
                ? Object.entries(fb.distractorAutopsy)
                : [];

              return (
                <fieldset
                  key={q.id}
                  style={{
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "8px",
                    padding: "14px",
                  }}
                >
                  <legend style={{ fontWeight: 700, paddingInline: "6px" }}>
                    {qIdx + 1}. {isEs ? q.prompt_es : q.prompt_en || q.prompt_es}
                  </legend>

                  {axisLabel && (
                    <div style={{ marginBottom: "10px" }}>
                      <span className="badge">{axisLabel}</span>
                    </div>
                  )}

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
                        <label key={idx} className="choice-row">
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
                        <label key={idx} className="choice-row">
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
                      className={`alert stack ${fb.correct ? "alert-success" : "alert-guide"}`}
                      style={{ marginTop: "12px", gap: "8px" }}
                    >
                      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                        <strong>
                          {fb.correct
                            ? isEs
                              ? "✓ Respuesta acertada"
                              : "✓ Accurate response"
                            : m.nous.guideFeedbackHeading}
                        </strong>
                        {!fb.correct && fb.chosenTrap && (
                          <span className="badge badge-warning">
                            {isEs ? "Trampa cognitiva:" : "Cognitive trap:"}{" "}
                            {getTrapLabel(fb.chosenTrap.trapType, locale).label}
                          </span>
                        )}
                      </div>

                      {!fb.correct && fb.chosenTrap && (
                        <p style={{ margin: 0 }}>
                          <strong>{getTrapLabel(fb.chosenTrap.trapType, locale).label}:</strong>{" "}
                          {isEs ? fb.chosenTrap.reasonEs : fb.chosenTrap.reasonEn}
                        </p>
                      )}

                      {(isEs ? fb.explanationEs : fb.explanationEn) && (
                        <p style={{ margin: 0 }}>{isEs ? fb.explanationEs : fb.explanationEn}</p>
                      )}

                      {autopsyEntries.length > 0 && (
                        <details>
                          <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                            {isEs
                              ? "Ver autopsia de distractores de este ítem"
                              : "View distractor autopsy for this item"}
                          </summary>
                          <ul style={{ margin: "8px 0 0", paddingLeft: "20px" }} className="stack">
                            {autopsyEntries.map(([optIdx, entry]) => {
                              const trapMeta = getTrapLabel(entry.trapType, locale);
                              const optText = opts[Number(optIdx)] ?? `#${Number(optIdx) + 1}`;
                              return (
                                <li key={optIdx}>
                                  <strong>
                                    {trapMeta.label} ({isEs ? "Opción" : "Option"} {Number(optIdx) + 1}):
                                  </strong>{" "}
                                  <span>{optText}</span> —{" "}
                                  <span>{isEs ? entry.reasonEs : entry.reasonEn}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </details>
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
    </>
  );
}
