"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { buildSandboxedHtmlDocument, type InteractiveResourceKind } from "@/lib/interactive-html";
import { getMessages, type Locale } from "@/i18n/format";

export interface InteractiveHtmlPlayerProps {
  title: string;
  description?: string | null;
  instructions?: string | null;
  kind: InteractiveResourceKind;
  htmlContent: string;
  lang: Locale;
  defaultHeightPx?: number;
}

export function InteractiveHtmlPlayer({
  title,
  description,
  instructions,
  kind,
  htmlContent,
  lang,
  defaultHeightPx = 440,
}: InteractiveHtmlPlayerProps) {
  const m = getMessages(lang);
  const isEs = lang === "es";
  const safeTitle = title.trim() || (isEs ? "Recurso interactivo" : "Interactive resource");
  const containerRef = useRef<HTMLElement | null>(null);
  const instructionsId = useId();

  const [resetCounter, setResetCounter] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  const srcDoc = useMemo(
    () => buildSandboxedHtmlDocument(htmlContent, { title: safeTitle, lang }),
    [htmlContent, safeTitle, lang]
  );

  useEffect(() => {
    function handleFullscreenChange() {
      const active = document.fullscreenElement === containerRef.current;
      setIsFullscreen(active);
      if (!active) {
        setIsExpanded(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isExpanded && !document.fullscreenElement) {
        setIsExpanded(false);
      }
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isExpanded]);

  async function toggleFullscreen() {
    const nextExpanded = !(isExpanded || isFullscreen);
    if (nextExpanded) {
      setIsExpanded(true);
      try {
        if (containerRef.current?.requestFullscreen) {
          await containerRef.current.requestFullscreen();
        }
      } catch {
        // Inline expanded fallback already active
      }
    } else {
      setIsExpanded(false);
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore fullscreen exit failure
      }
    }
  }

  const expandedStyles: React.CSSProperties =
    isExpanded && !isFullscreen
      ? {
          position: "fixed",
          inset: "16px",
          zIndex: 60,
          overflowY: "auto",
          background: "var(--bg-surface, #ffffff)",
          boxShadow: "0 20px 60px rgba(15, 23, 42, 0.35)",
        }
      : {
          background: isFullscreen ? "var(--bg-surface, #ffffff)" : undefined,
        };

  const kindLabel =
    kind === "minigame" ? m.interactive.minigameBadge : m.interactive.simulationBadge;

  return (
    <section
      ref={containerRef}
      lang={lang}
      className="card stack"
      style={expandedStyles}
      aria-label={safeTitle}
    >
      <div
        className="row"
        style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
      >
        <div className="stack" style={{ gap: "4px" }}>
          <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>{safeTitle}</h3>
            <span className="badge badge-info">{kindLabel}</span>
          </div>
          {description?.trim() && (
            <p className="muted" style={{ margin: 0 }}>
              {description.trim()}
            </p>
          )}
        </div>

        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            style={{ minHeight: "44px" }}
            onClick={() => setResetCounter((c) => c + 1)}
          >
            {m.interactive.reset}
          </button>
          <button
            type="button"
            className="btn"
            style={{ minHeight: "44px" }}
            aria-pressed={isExpanded || isFullscreen}
            onClick={() => void toggleFullscreen()}
          >
            {isExpanded || isFullscreen
              ? m.interactive.exitFullscreen
              : m.interactive.fullscreen}
          </button>
        </div>
      </div>

      {instructions?.trim() && (
        <div className="stack" style={{ gap: "6px" }}>
          <div>
            <button
              type="button"
              className="btn"
              style={{ minHeight: "44px" }}
              aria-expanded={showInstructions}
              aria-controls={instructionsId}
              onClick={() => setShowInstructions((v) => !v)}
            >
              {showInstructions
                ? m.interactive.hideInstructions
                : m.interactive.showInstructions}
            </button>
          </div>
          {showInstructions && (
            <div id={instructionsId} className="alert">
              <strong>{m.interactive.instructions}:</strong> {instructions.trim()}
            </div>
          )}
        </div>
      )}

      <iframe
        key={resetCounter}
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        title={safeTitle}
        loading="lazy"
        style={{
          width: "100%",
          height: isExpanded || isFullscreen ? "72vh" : `${defaultHeightPx}px`,
          minHeight: "320px",
          border: "1.5px solid var(--border-subtle)",
          borderRadius: "8px",
          background: "#FFFFFF",
          display: "block",
        }}
      />
    </section>
  );
}
