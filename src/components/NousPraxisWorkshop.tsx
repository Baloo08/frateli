"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import { countWords, type PraxisWorkshopConfig } from "@/lib/nous";

export interface CompanionCourseInfo {
  id: string;
  slug: string;
  titleEs: string;
  titleEn: string;
  enrolled: boolean;
}

export interface NousPraxisWorkshopProps {
  courseId: string;
  lessonId: string;
  locale: Locale;
  isPreviewer: boolean;
  isCompleted: boolean;
  praxis: PraxisWorkshopConfig;
  initialReflection?: string | null;
  initialEssayText?: string | null;
  initialOralChecked?: boolean;
  companionCourse?: CompanionCourseInfo | null;
  onStatusMsg?: (msg: string | null) => void;
  onErrorMsg?: (msg: string | null) => void;
}

export function NousPraxisWorkshop({
  courseId,
  lessonId,
  locale,
  isPreviewer,
  isCompleted,
  praxis,
  initialReflection = "",
  initialEssayText = "",
  initialOralChecked = false,
  companionCourse = null,
  onStatusMsg,
  onErrorMsg,
}: NousPraxisWorkshopProps) {
  const router = useRouter();
  const isEs = locale === "es";
  const m = getMessages(locale);

  const [reflection, setReflection] = useState(initialReflection ?? "");
  const [essayText, setEssayText] = useState(initialEssayText ?? "");
  const [oralChecked, setOralChecked] = useState(Boolean(initialOralChecked));
  const [saving, setSaving] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [localGuideMsg, setLocalGuideMsg] = useState<string | null>(null);
  const [localSuccessMsg, setLocalSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setReflection(initialReflection ?? "");
    setEssayText(initialEssayText ?? "");
    setOralChecked(Boolean(initialOralChecked));
    setLocalGuideMsg(null);
    setLocalSuccessMsg(null);
  }, [lessonId, initialReflection, initialEssayText, initialOralChecked]);

  const minWords = Math.max(1, praxis.minWords || 200);
  const wordCount = countWords(essayText);
  const meetsMinWords = wordCount >= minWords;
  const checklist = isEs ? praxis.oralChecklistEs : praxis.oralChecklistEn;

  async function savePraxis(submitComplete: boolean) {
    if (isPreviewer) return;
    setLocalGuideMsg(null);
    setLocalSuccessMsg(null);
    onErrorMsg?.(null);
    onStatusMsg?.(null);

    if (submitComplete && !meetsMinWords) {
      const msg = isEs
        ? `Tu composición tiene ${wordCount} palabras. Alcanza al menos ${minWords} palabras para completar el taller.`
        : `Your composition currently has ${wordCount} words. Please reach at least ${minWords} words to complete the workshop.`;
      setLocalGuideMsg(msg);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/learn/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          lessonId,
          nousReflection: reflection,
          praxisEssayText: essayText,
          praxisOralChecked: oralChecked,
          praxisSubmit: submitComplete,
          isCompleted: submitComplete,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data?.error ||
          (isEs ? "No se pudo guardar el taller." : "Could not save workshop progress.");
        setLocalGuideMsg(msg);
        onErrorMsg?.(msg);
        return;
      }

      const okMsg = submitComplete
        ? data?.certificate
          ? isEs
            ? `¡Taller completado y certificado emitido: ${data.certificate.verification_code}!`
            : `Workshop completed and certificate issued: ${data.certificate.verification_code}!`
          : isEs
          ? "Taller de Praxis guardado y completado."
          : "Praxis workshop saved and completed."
        : isEs
        ? "Borrador del taller guardado."
        : "Workshop draft saved.";

      setLocalSuccessMsg(okMsg);
      onStatusMsg?.(okMsg);
      router.refresh();
    } catch {
      const msg = isEs ? "Error de red al guardar el taller." : "Network error while saving workshop.";
      setLocalGuideMsg(msg);
      onErrorMsg?.(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleEnrollAndOpenCompanion() {
    if (!companionCourse || isPreviewer) return;
    setEnrolling(true);
    setLocalGuideMsg(null);
    try {
      const res = await fetch("/api/learn/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId: companionCourse.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setLocalGuideMsg(
          data?.error ||
            (isEs
              ? "No fue posible inscribirte en el taller complementario."
              : "Could not enroll in the companion workshop.")
        );
        return;
      }
      router.push(`/learn/courses/${companionCourse.id}`);
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <section
      className="card-calm stack"
      aria-labelledby="nous-praxis-heading"
      data-testid="nous-praxis-workshop"
    >
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <span className="badge badge-info">
            {isEs ? `Lema Frateli · «${praxis.mottoEs}»` : `Frateli Motto · “${praxis.mottoEn}”`}
          </span>
          <h3 id="nous-praxis-heading" style={{ margin: "10px 0 0" }}>
            {isEs
              ? `Taller de Praxis y Expresión Escrita (${m.nous.praxisMotto})`
              : `Praxis & Written Expression Workshop (${m.nous.praxisMotto})`}
          </h3>
        </div>
        <span className={`badge ${meetsMinWords ? "badge-success" : "badge-warning"}`}>
          {m.nous.wordCountLabel}: {wordCount} / {minWords}
        </span>
      </div>

      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor={`praxis-reflection-${lessonId}`}>
          {isEs ? praxis.reflectionPromptEs : praxis.reflectionPromptEn}
        </label>
        <textarea
          id={`praxis-reflection-${lessonId}`}
          rows={3}
          value={reflection}
          disabled={isPreviewer}
          onChange={(e) => setReflection(e.target.value)}
          placeholder={
            isEs
              ? "Escribe aquí tu reflexión personal breve..."
              : "Write your brief personal reflection here..."
          }
        />
      </div>

      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor={`praxis-essay-${lessonId}`}>
          {isEs ? praxis.espanolPromptEs : praxis.espanolPromptEn}
        </label>
        <textarea
          id={`praxis-essay-${lessonId}`}
          rows={8}
          value={essayText}
          disabled={isPreviewer}
          onChange={(e) => {
            setEssayText(e.target.value);
            if (localGuideMsg) setLocalGuideMsg(null);
          }}
          placeholder={
            isEs
              ? "Redacta tu composición estructurada (introducción, desarrollo y conclusión)..."
              : "Draft your structured essay (introduction, body, and conclusion)..."
          }
        />
        <div className="row" style={{ justifyContent: "space-between", marginTop: "4px" }}>
          <span className="hint">{m.nous.minWordsNotice}</span>
          <span className="hint" aria-live="polite">
            {meetsMinWords
              ? isEs
                ? `Requisito cumplido (${wordCount} palabras)`
                : `Requirement met (${wordCount} words)`
              : isEs
              ? `Faltan ${minWords - wordCount} palabras`
              : `${minWords - wordCount} words remaining`}
          </span>
        </div>
      </div>

      {checklist.length > 0 && (
        <div className="card stack" style={{ gap: "10px" }}>
          <strong>
            {isEs
              ? "Pauta de lectura oral expresiva"
              : "Expressive oral reading guide"}
          </strong>
          <ul style={{ margin: 0, paddingLeft: "20px" }} className="stack">
            {checklist.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
          <label className="choice-row">
            <input
              type="checkbox"
              checked={oralChecked}
              disabled={isPreviewer}
              onChange={(e) => setOralChecked(e.target.checked)}
            />
            <span>
              {isEs
                ? "He leído mi composición en voz alta siguiendo la pauta de dicción y pausas."
                : "I have read my composition aloud following the diction and pacing checklist."}
            </span>
          </label>
        </div>
      )}

      {localGuideMsg && (
        <div className="alert alert-guide" role="alert">
          {localGuideMsg}
        </div>
      )}

      {localSuccessMsg && (
        <div className="alert alert-success" role="status">
          {localSuccessMsg}
        </div>
      )}

      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={saving || isPreviewer}
          onClick={() => void savePraxis(false)}
        >
          {saving
            ? m.common.loading
            : isEs
            ? "Guardar borrador"
            : "Save draft"}
        </button>

        <button
          type="button"
          className="btn btn-primary"
          disabled={saving || isPreviewer || isCompleted}
          onClick={() => void savePraxis(true)}
        >
          {isCompleted
            ? isEs
              ? "Taller completado ✓"
              : "Workshop completed ✓"
            : isEs
            ? "Enviar composición y completar etapa"
            : "Submit essay & complete stage"}
        </button>
      </div>

      {companionCourse && (
        <div
          className="card row"
          style={{ justifyContent: "space-between", flexWrap: "wrap" }}
        >
          <div className="stack" style={{ gap: "4px" }}>
            <strong>{isEs ? companionCourse.titleEs : companionCourse.titleEn}</strong>
            <span className="hint">
              {isEs
                ? "Continúa practicando redacción (≥ 200 palabras) y lectura oral en el taller vinculado."
                : "Continue practicing essay writing (≥ 200 words) and oral reading in the companion workshop."}
            </span>
          </div>
          {companionCourse.enrolled || isPreviewer ? (
            <Link
              href={`/learn/courses/${companionCourse.id}`}
              className="btn btn-primary"
            >
              {m.nous.openCompanion}
            </Link>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={enrolling}
              onClick={() => void handleEnrollAndOpenCompanion()}
            >
              {enrolling ? m.common.loading : m.nous.enrollAndOpenCompanion}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
