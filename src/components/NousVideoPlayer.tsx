"use client";

import { useEffect, useRef, useState } from "react";
import { getMessages, type Locale } from "@/i18n/format";
import type { InterpolatedFeedback, InterpolatedQuestionPublic } from "@/lib/nous";

export interface NousVideoPlayerProps {
  courseId: string;
  lessonId: string;
  videoUrl: string;
  vttUrl: string | null;
  contentLocale: "es" | "en";
  locale: Locale;
  lastPositionSec?: number;
  isPreviewer: boolean;
  interpolatedQuestion?: InterpolatedQuestionPublic | null;
  initialFeedback?: InterpolatedFeedback | null;
  onReportProgress: (currentTime: number, isCompleted: boolean) => void | Promise<void>;
  onPositionUpdate?: (sec: number) => void;
  onUnlockedChange?: (unlocked: boolean) => void;
}

function formatTimestamp(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function NousVideoPlayer({
  courseId,
  lessonId,
  videoUrl,
  vttUrl,
  contentLocale,
  locale,
  lastPositionSec = 0,
  isPreviewer,
  interpolatedQuestion = null,
  initialFeedback = null,
  onReportProgress,
  onPositionUpdate,
  onUnlockedChange,
}: NousVideoPlayerProps) {
  const isEs = locale === "es";
  const m = getMessages(locale);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReportedAtRef = useRef<number>(0);

  const [feedback, setFeedback] = useState<InterpolatedFeedback | null>(initialFeedback);
  const [previewAnswered, setPreviewAnswered] = useState<boolean>(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(
    initialFeedback?.selectedIndex ?? null
  );
  const [dilemmaOpen, setDilemmaOpen] = useState<boolean>(Boolean(initialFeedback));
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const unlocked = !interpolatedQuestion || Boolean(feedback) || (isPreviewer && previewAnswered);

  useEffect(() => {
    setFeedback(initialFeedback);
    setSelectedIndex(initialFeedback?.selectedIndex ?? null);
    setPreviewAnswered(false);
    setDilemmaOpen(Boolean(initialFeedback));
    setErrorMsg(null);
  }, [lessonId, initialFeedback]);

  useEffect(() => {
    onUnlockedChange?.(unlocked);
  }, [unlocked, onUnlockedChange]);

  function enforcePauseGate(el: HTMLVideoElement): boolean {
    if (!interpolatedQuestion || unlocked) {
      return false;
    }
    if (el.currentTime >= interpolatedQuestion.interpolatedAtSec) {
      el.pause();
      el.currentTime = interpolatedQuestion.interpolatedAtSec;
      setDilemmaOpen(true);
      onPositionUpdate?.(interpolatedQuestion.interpolatedAtSec);
      return true;
    }
    return false;
  }

  async function handleDilemmaSubmit() {
    if (!interpolatedQuestion || selectedIndex === null) {
      setErrorMsg(
        isEs
          ? "Selecciona una de las cuatro opciones antes de confirmar."
          : "Please select one of the four options before submitting."
      );
      return;
    }

    setErrorMsg(null);

    if (isPreviewer) {
      setPreviewAnswered(true);
      onUnlockedChange?.(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/learn/video-dilemma", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          lessonId,
          selectedIndex,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErrorMsg(
          data?.error ||
            (isEs
              ? "No se pudo registrar tu respuesta. Inténtalo de nuevo."
              : "Could not save your answer. Please try again.")
        );
        return;
      }

      setFeedback({
        correct: Boolean(data.correct),
        selectedIndex: Number(data.selectedIndex),
        explanationEs: String(data.explanationEs ?? ""),
        explanationEn: String(data.explanationEn ?? ""),
      });
      onUnlockedChange?.(true);
    } catch {
      setErrorMsg(
        isEs
          ? "Error de conexión al guardar el mini-dilema."
          : "Network error while saving the mini-dilemma."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleContinueVideo() {
    const el = videoRef.current;
    if (!el || !unlocked) return;
    void el.play().catch(() => undefined);
  }

  const options = interpolatedQuestion
    ? isEs
      ? interpolatedQuestion.optionsEs
      : interpolatedQuestion.optionsEn
    : [];

  return (
    <div className="stack">
      {interpolatedQuestion && (
        <div
          className={`alert ${unlocked ? "alert-success" : "alert-guide"} row`}
          style={{ justifyContent: "space-between", flexWrap: "wrap" }}
        >
          <span>
            {unlocked
              ? m.nous.videoUnlocked
              : isEs
              ? `Pausa activa programada en ${formatTimestamp(interpolatedQuestion.interpolatedAtSec)}: responde el mini-dilema para desbloquear el resto de la cápsula.`
              : `Active pause scheduled at ${formatTimestamp(interpolatedQuestion.interpolatedAtSec)}: answer the mini-dilemma to unlock the rest of the capsule.`}
          </span>
          {!unlocked && !dilemmaOpen && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.pause();
                }
                setDilemmaOpen(true);
              }}
            >
              {isEs ? "Abrir mini-dilema" : "Open mini-dilemma"}
            </button>
          )}
        </div>
      )}

      <video
        ref={videoRef}
        controls
        preload="metadata"
        style={{ width: "100%", borderRadius: "8px", background: "#000" }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const resume = lastPositionSec ?? 0;
          if (resume > 0 && Number.isFinite(el.duration) && resume < el.duration) {
            if (interpolatedQuestion && !unlocked && resume >= interpolatedQuestion.interpolatedAtSec) {
              el.currentTime = Math.max(0, interpolatedQuestion.interpolatedAtSec - 1);
            } else {
              el.currentTime = resume;
            }
          }
        }}
        onSeeking={(e) => {
          enforcePauseGate(e.currentTarget);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          onPositionUpdate?.(Math.round(el.currentTime));
          if (enforcePauseGate(el)) {
            void onReportProgress(el.currentTime, false);
            return;
          }
          const now = Date.now();
          if (now - lastReportedAtRef.current >= 10_000) {
            lastReportedAtRef.current = now;
            void onReportProgress(el.currentTime, false);
          }
        }}
        onPause={(e) => {
          onPositionUpdate?.(Math.round(e.currentTarget.currentTime));
          void onReportProgress(e.currentTarget.currentTime, false);
        }}
        onEnded={(e) => {
          const el = e.currentTarget;
          if (enforcePauseGate(el)) {
            return;
          }
          void onReportProgress(el.duration || el.currentTime, true);
        }}
      >
        <source src={videoUrl} />
        {vttUrl && (
          <track
            src={vttUrl}
            kind="captions"
            srcLang={contentLocale}
            label={contentLocale === "es" ? "Español" : "English"}
            default
          />
        )}
      </video>

      {interpolatedQuestion && (dilemmaOpen || !unlocked || Boolean(feedback) || previewAnswered) && (
        <section
          className="nous-dilemma-panel stack"
          data-testid="nous-dilemma-panel"
          aria-labelledby="nous-dilemma-heading"
        >
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <h3 id="nous-dilemma-heading" style={{ margin: 0 }}>
              {m.nous.videoPausedTitle} · {formatTimestamp(interpolatedQuestion.interpolatedAtSec)}
            </h3>
            <span className={`badge ${unlocked ? "badge-success" : "badge-warning"}`}>
              {unlocked
                ? isEs
                  ? "Desbloqueado"
                  : "Unlocked"
                : isEs
                ? "Respuesta requerida"
                : "Answer required"}
            </span>
          </div>

          <p style={{ margin: 0, fontWeight: 600 }}>
            {isEs ? interpolatedQuestion.promptEs : interpolatedQuestion.promptEn}
          </p>

          <fieldset
            style={{ border: "none", padding: 0, margin: 0 }}
            aria-label={isEs ? "Opciones del mini-dilema" : "Mini-dilemma options"}
          >
            <div className="stack" style={{ gap: "8px" }}>
              {options.map((opt, idx) => (
                <label key={idx} className="choice-row">
                  <input
                    type="radio"
                    name={`nous-dilemma-${lessonId}`}
                    checked={selectedIndex === idx}
                    disabled={submitting}
                    onChange={() => {
                      setSelectedIndex(idx);
                      setErrorMsg(null);
                    }}
                  />
                  <span>{opt}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {errorMsg && (
            <div className="alert alert-guide" role="alert">
              {errorMsg}
            </div>
          )}

          {feedback && (
            <div
              className={`alert ${feedback.correct ? "alert-success" : "alert-guide"}`}
              role="status"
            >
              <strong>
                {feedback.correct
                  ? isEs
                    ? "Excelente criterio histórico"
                    : "Sound historical reasoning"
                  : m.nous.guideFeedbackHeading}
              </strong>
              <p style={{ margin: "6px 0 0" }}>
                {isEs ? feedback.explanationEs : feedback.explanationEn}
              </p>
            </div>
          )}

          {isPreviewer && previewAnswered && (
            <div className="alert alert-guide" role="status">
              <strong>{isEs ? "Vista previa docente/admin:" : "Instructor/Admin preview:"}</strong>{" "}
              {isEs
                ? "Respuesta verificada localmente en modo vista previa. La reproducción quedó desbloqueada."
                : "Response confirmed locally in preview mode. Playback is now unlocked."}
            </div>
          )}

          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting || selectedIndex === null}
              onClick={handleDilemmaSubmit}
            >
              {submitting
                ? m.common.loading
                : feedback
                ? isEs
                  ? "Actualizar respuesta"
                  : "Update answer"
                : isEs
                ? "Responder y desbloquear video"
                : "Submit & unlock video"}
            </button>

            {unlocked && (
              <button type="button" className="btn" onClick={handleContinueVideo}>
                {isEs ? "Continuar reproducción" : "Continue video"}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
