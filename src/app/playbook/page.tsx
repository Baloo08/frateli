import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { AppShell } from "@/components/AppShell";
import { InstitutionalDisclaimer } from "@/components/LegalDisclaimers";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.nav.playbook };
}

const PLAYBOOK_STAGES = [
  {
    num: 1,
    esTitle: "Etapa 1: Anclaje Nepsis",
    esSummary:
      "Todo aprendizaje duradero inicia con una pregunta con sentido. Antes de ver definiciones, el estudiante enfrenta una situación problema realista vinculada con la ciudadanía costarricense.",
    esDetail: "Objetivo: activar criterio propio y reducir la ansiedad frente a temas extensos.",
    enTitle: "Stage 1: Nepsis Anchor",
    enSummary:
      "Durable learning starts with a meaningful question. Before memorizing definitions, students examine a realistic civic scenario connected to Costa Rican history.",
    enDetail: "Goal: activate judgment and reduce anxiety before tackling dense material.",
  },
  {
    num: 2,
    esTitle: "Etapa 2: Micro-cápsula en video con pausa activa",
    esSummary:
      "Lección breve de 4 a 7 minutos con subtítulos sincronizados (.vtt). Al llegar al punto clave, el reproductor realiza una pausa activa y plantea un mini-dilema de 4 opciones.",
    esDetail: "El avance queda bloqueado hasta responder el mini-dilema para asegurar comprensión activa.",
    enTitle: "Stage 2: Micro-capsule Video with Active Pause",
    enSummary:
      "Focused 4 to 7 minute video lesson with synchronized captions (.vtt). At the key timestamp, playback pauses for a 4-option mini-dilemma.",
    enDetail: "Advancing further remains locked until the student answers the reflection check.",
  },
  {
    num: 3,
    esTitle: "Etapa 3: Contexto Histórico y Notas Guiadas (10-10-10)",
    esSummary:
      "Estructura en tres bloques sobrios: 10 líneas de contexto histórico, 10 conceptos fundamentales con definición precisa y 10 ideas de síntesis con diagrama visual.",
    esDetail: "Diseñado para lectura serena sin sobrecarga visual en móvil o escritorio.",
    enTitle: "Stage 3: Historical Context & 10-10-10 Guided Notes",
    enSummary:
      "Structured in three calm blocks: 10 lines of historical context, 10 core concepts with crisp definitions, and 10 synthesis takeaways with a visual diagram.",
    enDetail: "Designed for serene reading without visual clutter on mobile or desktop.",
  },
  {
    num: 4,
    esTitle: "Etapa 4: Dos Ejemplos Resueltos paso a paso",
    esSummary:
      "Dos reactivos tipo MEP analizados paso a paso: cómo leer la premisa, ubicar el período histórico y descartar opciones imprecisas sin apresurarse.",
    esDetail: "Modela el razonamiento antes de pasar al simulador.",
    enTitle: "Stage 4: Two Step-by-Step Worked Examples",
    enSummary:
      "Two MEP-style items solved step by step: how to read the stem, anchor the historical period, and eliminate imprecise options calmly.",
    enDetail: "Models sound reasoning before entering the practice simulator.",
  },
  {
    num: 5,
    esTitle: "Etapa 5: Práctica de Recuperación y Autopsia de Distractores",
    esSummary:
      "Simulador de 4 opciones con calificación sobre 100, umbral oficial MEP de 70/100 y desglose por eje temático. En modo práctica, cada distractor explica la trampa cognitiva que oculta.",
    esDetail:
      "Cuatro trampas frecuentes: anacronismo, absoluto, causa invertida y fuera de contexto, explicadas con tono formativo y respetuoso.",
    enTitle: "Stage 5: Retrieval Practice & Distractor Autopsy",
    enSummary:
      "Four-option simulator scored out of 100 with the 70/100 MEP passing threshold and thematic axis breakdown. In practice mode, each wrong option explains its underlying cognitive trap.",
    enDetail:
      "Four common traps: anachronism, absolute claim, reversed cause, and out-of-context statement, explained with respectful guidance.",
  },
  {
    num: 6,
    esTitle: "Etapa 6: Praxis y Cierre — «Servimos educando»",
    esSummary:
      "Cierre reflexivo con propósito cívico, composición escrita de al menos 200 palabras y lista de verificación para lectura oral pausada, enlazado directamente con el Taller de Español.",
    esDetail: "Integra comprensión histórica con expresión escrita y oral.",
    enTitle: "Stage 6: Praxis & Closing — «Serving by Teaching»",
    enSummary:
      "Civic reflection closing, written composition of at least 200 words, and a paced oral reading checklist connected directly to the Spanish Workshop.",
    enDetail: "Connects historical understanding with clear written and oral expression.",
  },
];

export default async function PlaybookPage() {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  const isEs = locale === "es";

  return (
    <AppShell user={user} locale={locale} activePortal="playbook">
      <div className="stack" style={{ maxWidth: "920px", margin: "0 auto", gap: "20px" }}>
        <section className="card stack">
          <div>
            <span className="badge">Convocatoria 01-2027 · Enfoque Nous</span>
          </div>
          <h1 style={{ marginBottom: 0 }}>{m.playbook.title}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {m.playbook.subtitle}
          </p>
          <div className="row">
            <Link href="/checkout" className="btn btn-primary">
              {m.playbook.ctaEnroll}
            </Link>
            <Link href="/catalog" className="btn">
              {m.playbook.ctaCatalog}
            </Link>
          </div>
        </section>

        <section className="stack" aria-label={isEs ? "Las 6 etapas del método Nous" : "The 6 stages of the Nous method"}>
          {PLAYBOOK_STAGES.map((stage) => (
            <article key={stage.num} className={stage.num % 2 === 1 ? "card stack" : "card-calm stack"}>
              <div className="row" style={{ gap: "10px" }}>
                <span className="nous-stage-num" aria-hidden="true">
                  {stage.num}
                </span>
                <h2 style={{ margin: 0 }}>{isEs ? stage.esTitle : stage.enTitle}</h2>
              </div>
              <p className="prose" style={{ margin: 0 }}>
                {isEs ? stage.esSummary : stage.enSummary}
              </p>
              <p className="muted" style={{ margin: 0, fontSize: "0.9375rem" }}>
                {isEs ? stage.esDetail : stage.enDetail}
              </p>
            </article>
          ))}
        </section>

        <InstitutionalDisclaimer locale={locale} />
      </div>
    </AppShell>
  );
}
