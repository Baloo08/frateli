"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";

interface SubmissionRow {
  id: string;
  student_name: string;
  assessment_title_es: string;
  assessment_title_en: string;
  attempt_no: number;
  final_score_pct: string | null;
  passed: boolean | null;
  teacher_feedback?: string | null;
  answers_json?: Record<string, unknown>;
}

export function TeacherAssessmentsClient({
  course,
  assessments,
  submissions,
  enrollments,
  locale,
}: {
  course: { id: string; title_es: string; title_en: string };
  assessments: {
    id: string;
    title_es: string;
    title_en: string;
    assessment_type?: "graded" | "practice";
    passing_score_pct: string;
  }[];
  submissions: SubmissionRow[];
  enrollments: {
    id: string;
    student_name: string;
    assessment_time_multiplier: string;
    assessment_untimed: boolean;
  }[];
  locale: Locale;
}) {
  const router = useRouter();
  const isEs = locale === "es";
  const m = getMessages(locale);

  const [titleEs, setTitleEs] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [assessmentType, setAssessmentType] = useState<"graded" | "practice">("graded");
  const [timeLimitMin, setTimeLimitMin] = useState<string>("");
  const [questionType, setQuestionType] = useState<
    "single_choice" | "multi_choice" | "true_false" | "short_answer"
  >("single_choice");
  const [promptEs, setPromptEs] = useState("");
  const [opt1, setOpt1] = useState("");
  const [opt2, setOpt2] = useState("");
  const [opt3, setOpt3] = useState("");
  const [correctIdx, setCorrectIdx] = useState(0);
  const [multiCorrectIndices, setMultiCorrectIndices] = useState<number[]>([0]);

  // Accessible grading dialog (replaces window.prompt)
  const gradeDialogRef = useRef<HTMLDialogElement | null>(null);
  const [gradingSub, setGradingSub] = useState<SubmissionRow | null>(null);
  const [gradeScore, setGradeScore] = useState("90");
  const [gradePassed, setGradePassed] = useState(true);
  const [gradeFeedback, setGradeFeedback] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gradeDialogError, setGradeDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function createQuickQuiz(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const options =
        questionType === "true_false"
          ? isEs
            ? ["Verdadero", "Falso"]
            : ["True", "False"]
          : questionType === "short_answer"
          ? []
          : [opt1, opt2, opt3].filter(Boolean);

      const optionsEn =
        questionType === "true_false"
          ? ["True", "False"]
          : options;
      const optionsEs =
        questionType === "true_false"
          ? ["Verdadero", "Falso"]
          : options;

      const correctAnswer =
        questionType === "short_answer"
          ? ""
          : questionType === "multi_choice"
          ? multiCorrectIndices
          : correctIdx;

      const res = await fetch(`/api/teach/courses/${course.id}/assessments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_assessment",
          assessmentType,
          titleEs,
          titleEn: titleEn || titleEs,
          passingScorePct: 70,
          timeLimitMin: timeLimitMin ? Number(timeLimitMin) : null,
          questions: [
            {
              questionType,
              promptEs,
              promptEn: promptEs,
              optionsEs,
              optionsEn,
              correctAnswer,
              points: 1,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || (isEs ? "Error al crear evaluación." : "Failed to create assessment."));
        return;
      }
      setTitleEs("");
      setTitleEn("");
      setPromptEs("");
      setOpt1("");
      setOpt2("");
      setOpt3("");
      setTimeLimitMin("");
      setStatusMsg(isEs ? "Evaluación publicada." : "Assessment published.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function openGradeDialog(sub: SubmissionRow) {
    setGradingSub(sub);
    setGradeDialogError(null);
    const initialScore = sub.final_score_pct !== null ? sub.final_score_pct : "90";
    setGradeScore(initialScore);
    setGradePassed(sub.passed ?? Number(initialScore) >= 70);
    setGradeFeedback(sub.teacher_feedback ?? "");
    gradeDialogRef.current?.showModal();
  }

  async function submitGrade(e: React.FormEvent) {
    e.preventDefault();
    if (!gradingSub) return;
    const score = Number(gradeScore);
    if (gradeScore.trim() === "" || Number.isNaN(score) || score < 0 || score > 100) {
      setGradeDialogError(
        isEs
          ? "Ingresa una nota numérica válida entre 0 y 100."
          : "Enter a valid numeric score between 0 and 100."
      );
      return;
    }

    setBusy(true);
    setGradeDialogError(null);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/teach/courses/${course.id}/assessments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade_submission",
          submissionId: gradingSub.id,
          manualScore: score,
          finalScorePct: score,
          passed: gradePassed,
          feedback: gradeFeedback,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        certificate?: { verification_code: string };
      } | null;
      if (!res.ok || !data) {
        setGradeDialogError(
          data?.error || (isEs ? "No se pudo calificar." : "Grading failed.")
        );
        return;
      }
      setGradeDialogError(null);
      gradeDialogRef.current?.close();
      setGradingSub(null);
      setStatusMsg(
        data.certificate
          ? isEs
            ? `Calificación guardada y certificado emitido: ${data.certificate.verification_code}`
            : `Grade saved and certificate issued: ${data.certificate.verification_code}`
          : isEs
          ? "Calificación guardada."
          : "Grade saved."
      );
      router.refresh();
    } catch {
      setGradeDialogError(
        isEs
          ? "Error de conexión al guardar la calificación. Intenta de nuevo."
          : "Network error while saving grade. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateAccommodation(enrollmentId: string, timeMultiplier: number, untimed: boolean) {
    await fetch(`/api/teach/courses/${course.id}/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_accommodation",
        enrollmentId,
        timeMultiplier,
        untimed,
      }),
    });
    router.refresh();
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{isEs ? "Evaluaciones y Calificaciones" : "Assessments & Grading"}</h1>
        <p className="hint" style={{ margin: 0 }}>{isEs ? course.title_es : course.title_en}</p>
        <div aria-live="polite">
          {errorMsg && <div className="alert alert-error" role="alert">{errorMsg}</div>}
          {statusMsg && <div className="alert alert-success">{statusMsg}</div>}
        </div>
      </section>

      <section className="grid-2">
        <div className="card stack">
          <h2>{isEs ? "Crear evaluación rápida" : "Create Quick Assessment"}</h2>
          <form onSubmit={createQuickQuiz}>
            <div className="field">
              <label htmlFor="a-tes">{isEs ? "Título (ES)" : "Title (ES)"}</label>
              <input id="a-tes" required value={titleEs} onChange={(e) => setTitleEs(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="a-ten">{isEs ? "Título (EN)" : "Title (EN)"}</label>
              <input id="a-ten" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="a-atype">{isEs ? "Modalidad" : "Type"}</label>
                <select
                  id="a-atype"
                  value={assessmentType}
                  onChange={(e) => setAssessmentType(e.target.value as "graded" | "practice")}
                >
                  <option value="graded">{isEs ? "Evaluación calificada" : "Graded Assessment"}</option>
                  <option value="practice">{isEs ? "Práctica interactiva" : "Interactive Practice"}</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="a-tlim">{isEs ? "Tiempo límite (min, opcional)" : "Time limit (min, optional)"}</label>
                <input
                  id="a-tlim"
                  type="number"
                  min={1}
                  value={timeLimitMin}
                  onChange={(e) => setTimeLimitMin(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="a-qtype">{isEs ? "Tipo de pregunta" : "Question type"}</label>
              <select
                id="a-qtype"
                value={questionType}
                onChange={(e) =>
                  setQuestionType(
                    e.target.value as "single_choice" | "multi_choice" | "true_false" | "short_answer"
                  )
                }
              >
                <option value="single_choice">{isEs ? "Opción única" : "Single choice"}</option>
                <option value="multi_choice">{isEs ? "Selección múltiple" : "Multiple choice"}</option>
                <option value="true_false">{isEs ? "Verdadero / Falso" : "True / False"}</option>
                <option value="short_answer">{isEs ? "Respuesta corta (revisión manual)" : "Short answer (manual grading)"}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="a-q">{isEs ? "Pregunta 1" : "Question 1"}</label>
              <input id="a-q" required value={promptEs} onChange={(e) => setPromptEs(e.target.value)} />
            </div>

            {(questionType === "single_choice" || questionType === "multi_choice") && (
              <>
                <div className="field">
                  <label htmlFor="a-o1">{isEs ? "Opción A" : "Option A"}</label>
                  <input id="a-o1" required value={opt1} onChange={(e) => setOpt1(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="a-o2">{isEs ? "Opción B" : "Option B"}</label>
                  <input id="a-o2" required value={opt2} onChange={(e) => setOpt2(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="a-o3">{isEs ? "Opción C" : "Option C"}</label>
                  <input id="a-o3" value={opt3} onChange={(e) => setOpt3(e.target.value)} />
                </div>
              </>
            )}

            {questionType === "single_choice" && (
              <div className="field">
                <label htmlFor="a-c">{isEs ? "Respuesta correcta" : "Correct option"}</label>
                <select id="a-c" value={correctIdx} onChange={(e) => setCorrectIdx(Number(e.target.value))}>
                  <option value={0}>{isEs ? "Opción A" : "Option A"}</option>
                  <option value={1}>{isEs ? "Opción B" : "Option B"}</option>
                  <option value={2}>{isEs ? "Opción C" : "Option C"}</option>
                </select>
              </div>
            )}

            {questionType === "multi_choice" && (
              <fieldset style={{ border: "1px solid var(--border-subtle)", borderRadius: "var(--radius)", padding: "12px", marginBottom: "14px", minWidth: 0, maxWidth: "100%" }}>
                <legend style={{ fontWeight: 700, fontSize: "0.9375rem" }}>{isEs ? "Opciones correctas" : "Correct options"}</legend>
                <div className="row">
                  {[0, 1, 2].map((idx) => (
                    <label key={idx} className="choice-row">
                      <input
                        type="checkbox"
                        checked={multiCorrectIndices.includes(idx)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setMultiCorrectIndices((prev) => Array.from(new Set([...prev, idx])));
                          } else {
                            setMultiCorrectIndices((prev) => prev.filter((x) => x !== idx));
                          }
                        }}
                      />
                      <span>
                        {isEs ? `Opción ${["A", "B", "C"][idx]}` : `Option ${["A", "B", "C"][idx]}`}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {questionType === "true_false" && (
              <div className="field">
                <label htmlFor="a-tf">{isEs ? "Respuesta correcta" : "Correct answer"}</label>
                <select id="a-tf" value={correctIdx} onChange={(e) => setCorrectIdx(Number(e.target.value))}>
                  <option value={0}>{isEs ? "Verdadero" : "True"}</option>
                  <option value={1}>{isEs ? "Falso" : "False"}</option>
                </select>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={busy}>
              {isEs ? "Publicar evaluación" : "Publish assessment"}
            </button>
          </form>
        </div>

        <div className="card stack">
          <h2>{isEs ? "Evaluaciones publicadas" : "Published Assessments"}</h2>
          {assessments.length === 0 ? (
            <p className="hint">{isEs ? "Aún no hay evaluaciones." : "No assessments yet."}</p>
          ) : (
            <ul>
              {assessments.map((a) => (
                <li key={a.id}>
                  <strong>{isEs ? a.title_es : a.title_en}</strong> — {a.passing_score_pct}% min
                </li>
              ))}
            </ul>
          )}

          <h3 style={{ margin: 0 }}>{isEs ? "Extensiones WCAG 2.2.1 (Tiempo)" : "WCAG 2.2.1 Time Accommodations"}</h3>
          {enrollments.map((enr) => (
            <div
              key={enr.id}
              className="row"
              style={{
                justifyContent: "space-between",
                padding: "8px 0",
                borderBottom: "1px solid var(--border-subtle)",
              }}
            >
              <span>{enr.student_name}</span>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => updateAccommodation(enr.id, 1.5, false)}
                >
                  1.5×
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => updateAccommodation(enr.id, 2.0, true)}
                >
                  {isEs ? "Sin límite" : "Untimed"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="sub-cap">
        <table>
          <caption id="sub-cap">{isEs ? "Entregas de estudiantes" : "Student Submissions"}</caption>
          <thead>
            <tr>
              <th scope="col">{isEs ? "Estudiante" : "Student"}</th>
              <th scope="col">{isEs ? "Evaluación" : "Assessment"}</th>
              <th scope="col">{isEs ? "Intento" : "Attempt"}</th>
              <th scope="col">{isEs ? "Nota" : "Score"}</th>
              <th scope="col">{isEs ? "Acción" : "Action"}</th>
            </tr>
          </thead>
          <tbody>
            {submissions.map((s) => (
              <tr key={s.id}>
                <td>{s.student_name}</td>
                <td>{isEs ? s.assessment_title_es : s.assessment_title_en}</td>
                <td>#{s.attempt_no}</td>
                <td>
                  {s.final_score_pct !== null
                    ? `${s.final_score_pct}%`
                    : isEs
                    ? "Pendiente"
                    : "Pending"}
                </td>
                <td>
                  <button type="button" className="btn" onClick={() => openGradeDialog(s)}>
                    {isEs ? "Calificar / Ajustar" : "Grade / Override"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Accessible Manual Grading Modal */}
      <dialog ref={gradeDialogRef} aria-labelledby="grade-modal-title" onClose={() => setGradeDialogError(null)}>
        <form onSubmit={submitGrade} className="stack">
          <h2 id="grade-modal-title" style={{ margin: 0 }}>
            {m.a11y.gradeModalTitle}
          </h2>
          {gradeDialogError && (
            <div className="alert alert-error" role="alert">
              {gradeDialogError}
            </div>
          )}
          {gradingSub && (
            <>
              <p className="hint" style={{ margin: 0 }}>
                {gradingSub.student_name} —{" "}
                {isEs ? gradingSub.assessment_title_es : gradingSub.assessment_title_en} (#
                {gradingSub.attempt_no})
              </p>
              {gradingSub.answers_json && Object.keys(gradingSub.answers_json).length > 0 && (
                <div className="alert">
                  <strong>{isEs ? "Respuestas enviadas:" : "Submitted answers:"}</strong>
                  <pre style={{ margin: "6px 0 0", overflow: "auto", fontSize: "0.875rem" }}>
                    {JSON.stringify(gradingSub.answers_json, null, 2)}
                  </pre>
                </div>
              )}
            </>
          )}
          <div className="field">
            <label htmlFor="grade-score">{m.a11y.scoreLabel}</label>
            <input
              id="grade-score"
              type="number"
              min={0}
              max={100}
              step="0.01"
              required
              value={gradeScore}
              onChange={(e) => {
                setGradeScore(e.target.value);
                const n = Number(e.target.value);
                if (Number.isFinite(n)) setGradePassed(n >= 70);
              }}
            />
          </div>
          <label className="choice-row">
            <input
              type="checkbox"
              checked={gradePassed}
              onChange={(e) => setGradePassed(e.target.checked)}
            />
            <span>{isEs ? "Marcar como aprobado" : "Mark as passed"}</span>
          </label>
          <div className="field">
            <label htmlFor="grade-feedback">{m.a11y.feedbackLabel}</label>
            <textarea
              id="grade-feedback"
              value={gradeFeedback}
              onChange={(e) => setGradeFeedback(e.target.value)}
            />
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              onClick={() => gradeDialogRef.current?.close()}
            >
              {m.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {m.a11y.submit}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
