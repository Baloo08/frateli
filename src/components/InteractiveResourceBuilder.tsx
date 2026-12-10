"use client";

import { useId, useMemo, useState } from "react";
import type {
  InteractiveResourceKind,
  InteractiveResourceRecord,
  InteractiveSourceProvider,
} from "@/lib/interactive-resources";
import { getMessages, translateStatus, type Locale } from "@/i18n/format";
import { InteractiveHtmlPlayer } from "./InteractiveHtmlPlayer";

export interface InteractiveResourceBuilderProps {
  locale: Locale;
  mode: "admin" | "teach";
  aiConfigured: boolean;
  initialResources: InteractiveResourceRecord[];
  courses?: { id: string; title_es: string; title_en: string }[];
  lessons?: { id: string; course_id?: string; title_es: string; title_en: string }[];
  fixedCourseId?: string;
  activeLessonId?: string;
}

function getStarterHtmlTemplate(kind: InteractiveResourceKind, locale: Locale): string {
  const isEs = locale === "es";
  if (kind === "minigame") {
    return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; background: #f8fafc; color: #0f172a; }
    main { max-width: 560px; margin: 0 auto; background: #fff; padding: 16px; border-radius: 10px; border: 1px solid #cbd5e1; }
    button { min-height: 44px; padding: 8px 16px; border-radius: 8px; border: 1px solid #1d4ed8; background: #1d4ed8; color: #fff; cursor: pointer; font-weight: 600; }
    button:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
    .hud { display: flex; justify-content: space-between; margin-bottom: 12px; font-weight: 600; }
  </style>
</head>
<body>
  <main>
    <h1>${isEs ? "Minijuego de práctica rápida" : "Quick Practice Minigame"}</h1>
    <div class="hud">
      <span>${isEs ? "Puntuación" : "Score"}: <strong id="score">0</strong></span>
      <span>${isEs ? "Racha" : "Streak"}: <strong id="streak">0</strong></span>
    </div>
    <p id="prompt">${isEs ? "¿Cuál es el ratio mínimo WCAG AA para texto normal?" : "What is the minimum WCAG AA contrast ratio for normal text?"}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button type="button" data-answer="wrong">3.0:1</button>
      <button type="button" data-answer="right">4.5:1</button>
      <button type="button" id="reset">${isEs ? "Reiniciar" : "Reset"}</button>
    </div>
    <p id="feedback" aria-live="polite" style="margin-top:12px;font-weight:600;"></p>
  </main>
  <script>
    var score = 0, streak = 0;
    var scoreEl = document.getElementById("score");
    var streakEl = document.getElementById("streak");
    var feedbackEl = document.getElementById("feedback");
    document.querySelectorAll("button[data-answer]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.getAttribute("data-answer") === "right") {
          score += 10; streak += 1;
          feedbackEl.textContent = "${isEs ? "¡Correcto! 4.5:1 es el estándar WCAG AA." : "Correct! 4.5:1 is the WCAG AA standard."}";
        } else {
          streak = 0;
          feedbackEl.textContent = "${isEs ? "Intenta de nuevo: texto normal requiere 4.5:1." : "Try again: normal text requires 4.5:1."}";
        }
        scoreEl.textContent = String(score);
        streakEl.textContent = String(streak);
      });
    });
    document.getElementById("reset").addEventListener("click", function () {
      score = 0; streak = 0;
      scoreEl.textContent = "0"; streakEl.textContent = "0";
      feedbackEl.textContent = "";
    });
  </script>
</body>
</html>`;
  }

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; background: #f8fafc; color: #0f172a; }
    main { max-width: 560px; margin: 0 auto; background: #fff; padding: 16px; border-radius: 10px; border: 1px solid #cbd5e1; }
    label { display: block; font-weight: 600; margin-bottom: 6px; }
    input[type="range"] { width: 100%; min-height: 44px; }
    .box { margin-top: 12px; padding: 12px; border-radius: 8px; background: #eff6ff; border: 1px solid #bfdbfe; }
  </style>
</head>
<body>
  <main>
    <h1>${isEs ? "Simulador interactivo" : "Interactive Simulator"}</h1>
    <label for="slider">${isEs ? "Valor de entrada" : "Input value"}: <span id="val">50</span>%</label>
    <input id="slider" type="range" min="0" max="100" value="50" />
    <div class="box" aria-live="polite" id="result">${isEs ? "Estado estable (50%)" : "Stable state (50%)"}</div>
  </main>
  <script>
    var slider = document.getElementById("slider");
    var val = document.getElementById("val");
    var result = document.getElementById("result");
    slider.addEventListener("input", function () {
      val.textContent = slider.value;
      var n = Number(slider.value);
      result.textContent = n >= 70
        ? "${isEs ? "Aprobado: umbral alcanzado (" : "Passed: threshold reached ("}" + n + "%)"
        : "${isEs ? "En progreso (" : "In progress ("}" + n + "%)";
    });
  </script>
</body>
</html>`;
}

export function InteractiveResourceBuilder({
  locale,
  mode,
  aiConfigured,
  initialResources,
  courses = [],
  lessons = [],
  fixedCourseId,
  activeLessonId,
}: InteractiveResourceBuilderProps) {
  const isEs = locale === "es";
  const m = getMessages(locale);
  const uid = useId();

  const [resources, setResources] = useState<InteractiveResourceRecord[]>(initialResources);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [resourceKind, setResourceKind] = useState<InteractiveResourceKind>("simulation");
  const [sourceProvider, setSourceProvider] = useState<InteractiveSourceProvider>("manual");
  const [topicPrompt, setTopicPrompt] = useState("");
  const [titleEs, setTitleEs] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [descriptionEs, setDescriptionEs] = useState("");
  const [descriptionEn, setDescriptionEn] = useState("");
  const [instructionsEs, setInstructionsEs] = useState("");
  const [instructionsEn, setInstructionsEn] = useState("");
  const [htmlContent, setHtmlContent] = useState(() =>
    getStarterHtmlTemplate("simulation", locale)
  );
  const [courseId, setCourseId] = useState<string>(fixedCourseId ?? "");
  const [lessonId, setLessonId] = useState<string>(activeLessonId ?? "");
  const [isPublished, setIsPublished] = useState(true);

  const [showLivePreview, setShowLivePreview] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [attachSelections, setAttachSelections] = useState<Record<string, string>>({});

  const [aiBusy, setAiBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [itemBusyId, setItemBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredLessons = useMemo(() => {
    const effectiveCourse = mode === "teach" ? fixedCourseId : courseId;
    if (!effectiveCourse) return lessons;
    return lessons.filter((l) => !l.course_id || l.course_id === effectiveCourse);
  }, [lessons, mode, fixedCourseId, courseId]);

  function resetForm() {
    setEditingId(null);
    setSourceProvider("manual");
    setTopicPrompt("");
    setTitleEs("");
    setTitleEn("");
    setDescriptionEs("");
    setDescriptionEn("");
    setInstructionsEs("");
    setInstructionsEn("");
    setHtmlContent(getStarterHtmlTemplate(resourceKind, locale));
    setCourseId(fixedCourseId ?? "");
    setLessonId(activeLessonId ?? "");
    setIsPublished(true);
  }

  function startEditing(item: InteractiveResourceRecord) {
    setEditingId(item.id);
    setResourceKind(item.resource_kind);
    setSourceProvider(item.source_provider);
    setTopicPrompt(item.topic_prompt ?? "");
    setTitleEs(item.title_es);
    setTitleEn(item.title_en);
    setDescriptionEs(item.description_es ?? "");
    setDescriptionEn(item.description_en ?? "");
    setInstructionsEs(item.instructions_es ?? "");
    setInstructionsEn(item.instructions_en ?? "");
    setHtmlContent(item.html_content);
    setCourseId(item.course_id ?? fixedCourseId ?? "");
    setLessonId(item.lesson_id ?? "");
    setIsPublished(item.is_published);
    setShowLivePreview(true);
    setErrorMessage(null);
    setStatusMessage(
      isEs
        ? `Editando "${item.title_es}"`
        : `Editing "${item.title_en}"`
    );
  }

  async function handleGenerateAi() {
    if (topicPrompt.trim().length < 3) {
      setErrorMessage(
        isEs
          ? "Ingresa un tema de al menos 3 caracteres para generar con IA."
          : "Enter a topic of at least 3 characters to generate with AI."
      );
      return;
    }

    setAiBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const effectiveCourseId = (mode === "teach" ? fixedCourseId : courseId) || undefined;
      const effectiveLessonId = lessonId || undefined;
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: resourceKind === "simulation" ? "html_simulation" : "html_minigame",
          courseId: effectiveCourseId,
          lessonId: effectiveLessonId,
          topic: topicPrompt.trim(),
          locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || (isEs ? "Error al generar con IA." : "AI generation failed."));
        return;
      }

      const generated = data.resource || data.draft || data;
      setTitleEs(generated.titleEs || topicPrompt.trim());
      setTitleEn(generated.titleEn || topicPrompt.trim());
      setDescriptionEs(generated.descriptionEs || "");
      setDescriptionEn(generated.descriptionEn || "");
      setInstructionsEs(generated.instructionsEs || "");
      setInstructionsEn(generated.instructionsEn || "");
      setHtmlContent(generated.htmlContent || "");
      setSourceProvider("ai_generated");
      setShowLivePreview(true);
      setStatusMessage(
        isEs
          ? "Borrador HTML generado con Gemini. Revisa la vista previa y guarda."
          : "HTML draft generated with Gemini. Review the live preview and save."
      );
    } catch {
      setErrorMessage(isEs ? "Error de red al contactar Gemini." : "Network error contacting Gemini.");
    } finally {
      setAiBusy(false);
    }
  }

  async function handleSaveResource(e: React.FormEvent) {
    e.preventDefault();
    setSaveBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const effectiveCourseId = mode === "teach" ? fixedCourseId ?? null : courseId || null;
    const effectiveLessonId = lessonId || null;

    try {
      if (editingId) {
        const res = await fetch(`/api/resources/interactive/${editingId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            titleEs,
            titleEn,
            descriptionEs,
            descriptionEn,
            instructionsEs: instructionsEs || null,
            instructionsEn: instructionsEn || null,
            resourceKind,
            htmlContent,
            courseId: effectiveCourseId,
            lessonId: effectiveLessonId,
            isPublished,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMessage(data.error || (isEs ? "Error al actualizar." : "Update failed."));
          return;
        }
        setResources((prev) => prev.map((r) => (r.id === editingId ? data.resource : r)));
        setStatusMessage(isEs ? "Recurso actualizado." : "Resource updated.");
        resetForm();
      } else {
        const res = await fetch("/api/resources/interactive", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            titleEs,
            titleEn,
            descriptionEs,
            descriptionEn,
            instructionsEs: instructionsEs || null,
            instructionsEn: instructionsEn || null,
            resourceKind,
            htmlContent,
            topicPrompt: topicPrompt.trim() || null,
            sourceProvider,
            courseId: effectiveCourseId,
            lessonId: effectiveLessonId,
            isPublished,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMessage(data.error || (isEs ? "Error al guardar." : "Save failed."));
          return;
        }
        setResources((prev) => [data.resource, ...prev]);
        setStatusMessage(isEs ? "Recurso interactivo guardado." : "Interactive resource saved.");
        resetForm();
      }
    } catch {
      setErrorMessage(isEs ? "Error de red al guardar." : "Network error while saving.");
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleQuickAttach(item: InteractiveResourceRecord) {
    const selectedLessonId = attachSelections[item.id] ?? item.lesson_id ?? "";
    const targetLesson = lessons.find((l) => l.id === selectedLessonId);
    const targetCourseId =
      mode === "teach"
        ? fixedCourseId ?? null
        : targetLesson?.course_id ?? item.course_id ?? null;

    setItemBusyId(item.id);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/resources/interactive/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId,
          lessonId: selectedLessonId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || (isEs ? "No se pudo adjuntar." : "Attach failed."));
        return;
      }
      setResources((prev) => prev.map((r) => (r.id === item.id ? data.resource : r)));
      setStatusMessage(
        selectedLessonId
          ? isEs
            ? "Recurso adjuntado a la lección."
            : "Resource attached to lesson."
          : isEs
          ? "Recurso desvinculado de la lección."
          : "Resource detached from lesson."
      );
    } finally {
      setItemBusyId(null);
    }
  }

  async function handleTogglePublished(item: InteractiveResourceRecord) {
    setItemBusyId(item.id);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/resources/interactive/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isPublished: !item.is_published }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || (isEs ? "No se pudo actualizar estado." : "Status update failed."));
        return;
      }
      setResources((prev) => prev.map((r) => (r.id === item.id ? data.resource : r)));
    } finally {
      setItemBusyId(null);
    }
  }

  async function handleConfirmDelete(id: string) {
    setItemBusyId(id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/resources/interactive/${id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || (isEs ? "No se pudo eliminar." : "Delete failed."));
        return;
      }
      setResources((prev) => prev.filter((r) => r.id !== id));
      setPendingDeleteId(null);
      if (editingId === id) {
        resetForm();
      }
      setStatusMessage(isEs ? "Recurso eliminado." : "Resource deleted.");
    } finally {
      setItemBusyId(null);
    }
  }

  return (
    <section className="card stack" aria-label={isEs ? "Simulaciones y minijuegos HTML" : "HTML Simulations & Minigames"}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
        <div className="stack" style={{ gap: "4px" }}>
          <h2 style={{ margin: 0 }}>
            {isEs
              ? "Simulaciones y Minijuegos Interactivos (HTML)"
              : "Interactive HTML Simulations & Minigames"}
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            {isEs
              ? "Genera con Gemini IA o edita HTML5 autocontenido y ejecútalo en un sandbox seguro."
              : "Generate with Gemini AI or author self-contained HTML5 and run inside a secure sandbox."}
          </p>
        </div>

        <button
          type="button"
          className="btn"
          style={{ minHeight: "44px" }}
          aria-pressed={showLivePreview}
          onClick={() => setShowLivePreview((v) => !v)}
        >
          {m.interactive.livePreview}
        </button>
      </div>

      {statusMessage && (
        <div role="status" aria-live="polite" className="alert alert-success">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div role="alert" aria-live="assertive" className="alert alert-error">
          {errorMessage}
        </div>
      )}

      {/* Kind & AI generation panel */}
      <div className="card stack" style={{ background: "var(--bg-muted)" }}>
        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${uid}-kind`}>
              {isEs ? "Tipo de recurso interactivo" : "Interactive resource type"}
            </label>
            <select
              id={`${uid}-kind`}
              value={resourceKind}
              style={{ minHeight: "44px" }}
              onChange={(e) => {
                const next = e.target.value as InteractiveResourceKind;
                setResourceKind(next);
                if (!editingId && !titleEs && !titleEn) {
                  setHtmlContent(getStarterHtmlTemplate(next, locale));
                }
              }}
            >
              <option value="simulation">{m.interactive.simulationBadge}</option>
              <option value="minigame">{m.interactive.minigameBadge}</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${uid}-topic`}>
              {isEs ? "Tema o prompt para Gemini IA" : "Topic or prompt for Gemini AI"}
            </label>
            <input
              id={`${uid}-topic`}
              type="text"
              style={{ minHeight: "44px" }}
              value={topicPrompt}
              onChange={(e) => setTopicPrompt(e.target.value)}
              placeholder={
                isEs
                  ? "Ej: Simulador de circuitos en serie y paralelo"
                  : "E.g.: Series and parallel circuit simulator"
              }
            />
          </div>
        </div>

        <div className="row" style={{ gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ minHeight: "44px" }}
            disabled={aiBusy || !aiConfigured}
            onClick={() => void handleGenerateAi()}
          >
            {aiBusy ? m.common.loading : m.interactive.aiGenerate}
          </button>

          <button
            type="button"
            className="btn"
            style={{ minHeight: "44px" }}
            onClick={() => {
              setHtmlContent(getStarterHtmlTemplate(resourceKind, locale));
              setSourceProvider("manual");
            }}
          >
            {isEs ? "Cargar plantilla base HTML" : "Insert starter HTML template"}
          </button>

          {!aiConfigured && (
            <span className="muted">
              {isEs
                ? "Gemini no configurado: puedes crear y guardar recursos HTML manualmente."
                : "Gemini not configured: you can author and save HTML resources manually."}
            </span>
          )}
        </div>
      </div>

      {/* Authoring / Editing form */}
      <form onSubmit={handleSaveResource} className="stack">
        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${uid}-title-es`}>
              {isEs ? "Título (Español)" : "Title (Spanish)"}
            </label>
            <input
              id={`${uid}-title-es`}
              type="text"
              required
              minLength={2}
              style={{ minHeight: "44px" }}
              value={titleEs}
              onChange={(e) => setTitleEs(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor={`${uid}-title-en`}>
              {isEs ? "Título (Inglés)" : "Title (English)"}
            </label>
            <input
              id={`${uid}-title-en`}
              type="text"
              required
              minLength={2}
              style={{ minHeight: "44px" }}
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
            />
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${uid}-desc-es`}>
              {isEs ? "Descripción (Español)" : "Description (Spanish)"}
            </label>
            <input
              id={`${uid}-desc-es`}
              type="text"
              style={{ minHeight: "44px" }}
              value={descriptionEs}
              onChange={(e) => setDescriptionEs(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor={`${uid}-desc-en`}>
              {isEs ? "Descripción (Inglés)" : "Description (English)"}
            </label>
            <input
              id={`${uid}-desc-en`}
              type="text"
              style={{ minHeight: "44px" }}
              value={descriptionEn}
              onChange={(e) => setDescriptionEn(e.target.value)}
            />
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${uid}-inst-es`}>
              {isEs ? "Instrucciones (Español)" : "Instructions (Spanish)"}
            </label>
            <input
              id={`${uid}-inst-es`}
              type="text"
              style={{ minHeight: "44px" }}
              value={instructionsEs}
              onChange={(e) => setInstructionsEs(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor={`${uid}-inst-en`}>
              {isEs ? "Instrucciones (Inglés)" : "Instructions (English)"}
            </label>
            <input
              id={`${uid}-inst-en`}
              type="text"
              style={{ minHeight: "44px" }}
              value={instructionsEn}
              onChange={(e) => setInstructionsEn(e.target.value)}
            />
          </div>
        </div>

        <div className="grid-2">
          {mode === "admin" && (
            <div className="field">
              <label htmlFor={`${uid}-course`}>
                {isEs ? "Curso destino (opcional)" : "Target course (optional)"}
              </label>
              <select
                id={`${uid}-course`}
                style={{ minHeight: "44px" }}
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setLessonId("");
                }}
              >
                <option value="">
                  {isEs ? "Biblioteca global (sin curso)" : "Global library (no course)"}
                </option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isEs ? c.title_es : c.title_en}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor={`${uid}-lesson`}>
              {isEs ? "Lección asociada (opcional)" : "Attached lesson (optional)"}
            </label>
            <select
              id={`${uid}-lesson`}
              style={{ minHeight: "44px" }}
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
            >
              <option value="">
                {isEs ? "Sin lección específica" : "No specific lesson"}
              </option>
              {filteredLessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {isEs ? l.title_es : l.title_en}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${uid}-html`}>
            {m.interactive.manualTab} (HTML5)
          </label>
          <textarea
            id={`${uid}-html`}
            rows={10}
            required
            value={htmlContent}
            onChange={(e) => setHtmlContent(e.target.value)}
            style={{ fontFamily: "monospace", fontSize: "0.9rem" }}
          />
        </div>

        <div className="row" style={{ gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <label className="row" style={{ gap: "8px", alignItems: "center", minHeight: "44px" }}>
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
            />
            <span>{isEs ? "Publicado para estudiantes" : "Published for students"}</span>
          </label>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ minHeight: "44px" }}
            disabled={saveBusy}
          >
            {saveBusy
              ? m.common.loading
              : editingId
              ? isEs
                ? "Actualizar recurso"
                : "Update resource"
              : m.interactive.saveResource}
          </button>

          {editingId && (
            <button
              type="button"
              className="btn"
              style={{ minHeight: "44px" }}
              onClick={resetForm}
            >
              {m.common.cancel}
            </button>
          )}
        </div>
      </form>

      {showLivePreview && (
        <div className="stack">
          <h3 style={{ margin: 0 }}>{m.interactive.livePreview}</h3>
          <InteractiveHtmlPlayer
            title={
              (isEs ? titleEs : titleEn) ||
              (isEs ? "Vista previa interactiva" : "Interactive preview")
            }
            description={isEs ? descriptionEs : descriptionEn}
            instructions={isEs ? instructionsEs : instructionsEn}
            kind={resourceKind}
            htmlContent={htmlContent}
            lang={locale}
            defaultHeightPx={380}
          />
        </div>
      )}

      {/* Saved Resources Library */}
      <div className="stack" style={{ marginTop: "8px" }}>
        <h3 style={{ margin: 0 }}>
          {isEs
            ? `Biblioteca guardada (${resources.length})`
            : `Saved library (${resources.length})`}
        </h3>

        {resources.length === 0 ? (
          <p className="muted">
            {isEs
              ? "Aún no hay simulaciones ni minijuegos HTML guardados."
              : "No HTML simulations or minigames saved yet."}
          </p>
        ) : (
          <div className="stack">
            {resources.map((item) => {
              const title = isEs ? item.title_es : item.title_en;
              const desc = isEs ? item.description_es : item.description_en;
              const isPreviewing = previewItemId === item.id;
              const selectedAttachLesson =
                attachSelections[item.id] ?? item.lesson_id ?? "";
              const availableLessonsForItem =
                mode === "teach"
                  ? filteredLessons
                  : lessons.filter(
                      (l) => !item.course_id || !l.course_id || l.course_id === item.course_id
                    );

              return (
                <article key={item.id} className="card stack">
                  <div
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                    }}
                  >
                    <div className="stack" style={{ gap: "4px" }}>
                      <div className="row" style={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                        <strong>{title}</strong>
                        <span className="badge badge-info">
                          {item.resource_kind === "minigame"
                            ? m.interactive.minigameBadge
                            : m.interactive.simulationBadge}
                        </span>
                        <span className="badge">
                          {item.source_provider === "ai_generated"
                            ? "Gemini AI"
                            : isEs
                            ? "Manual"
                            : "Manual"}
                        </span>
                        <span className="badge">
                          {item.is_published
                            ? translateStatus("published", locale)
                            : translateStatus("draft", locale)}
                        </span>
                      </div>
                      {desc && <p className="muted" style={{ margin: 0 }}>{desc}</p>}
                      <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                        {(isEs ? item.course_title_es : item.course_title_en) ||
                          (isEs ? "Sin curso" : "Unassigned course")}
                        {" · "}
                        {(isEs ? item.lesson_title_es : item.lesson_title_en) ||
                          (isEs ? "Sin lección" : "No lesson attached")}
                      </p>
                    </div>

                    <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: "44px" }}
                        onClick={() =>
                          setPreviewItemId((cur) => (cur === item.id ? null : item.id))
                        }
                      >
                        {isPreviewing
                          ? isEs
                            ? "Ocultar"
                            : "Hide"
                          : isEs
                          ? "Probar / Jugar"
                          : "Play / Preview"}
                      </button>

                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: "44px" }}
                        onClick={() => startEditing(item)}
                      >
                        {m.common.edit}
                      </button>

                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: "44px" }}
                        disabled={itemBusyId === item.id}
                        onClick={() => void handleTogglePublished(item)}
                      >
                        {item.is_published
                          ? isEs
                            ? "Despublicar"
                            : "Unpublish"
                          : m.common.publish}
                      </button>

                      {pendingDeleteId === item.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger"
                            style={{ minHeight: "44px" }}
                            disabled={itemBusyId === item.id}
                            onClick={() => void handleConfirmDelete(item.id)}
                          >
                            {isEs ? "Confirmar eliminar" : "Confirm delete"}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ minHeight: "44px" }}
                            onClick={() => setPendingDeleteId(null)}
                          >
                            {m.common.cancel}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger"
                          style={{ minHeight: "44px" }}
                          onClick={() => setPendingDeleteId(item.id)}
                        >
                          {m.common.delete}
                        </button>
                      )}
                    </div>
                  </div>

                  {availableLessonsForItem.length > 0 && (
                    <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <label htmlFor={`${uid}-attach-${item.id}`} className="visually-hidden">
                        {m.interactive.attachToLesson}
                      </label>
                      <select
                        id={`${uid}-attach-${item.id}`}
                        style={{ minHeight: "44px", width: "100%", maxWidth: "min(100%, 360px)" }}
                        value={selectedAttachLesson}
                        onChange={(e) =>
                          setAttachSelections((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">
                          {isEs ? "— Sin lección —" : "— Detached —"}
                        </option>
                        {availableLessonsForItem.map((l) => (
                          <option key={l.id} value={l.id}>
                            {isEs ? l.title_es : l.title_en}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: "44px" }}
                        disabled={itemBusyId === item.id}
                        onClick={() => void handleQuickAttach(item)}
                      >
                        {isEs ? "Adjuntar" : "Attach"}
                      </button>
                    </div>
                  )}

                  {isPreviewing && (
                    <InteractiveHtmlPlayer
                      title={title}
                      description={desc}
                      instructions={isEs ? item.instructions_es : item.instructions_en}
                      kind={item.resource_kind}
                      htmlContent={item.html_content}
                      lang={locale}
                      defaultHeightPx={380}
                    />
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
