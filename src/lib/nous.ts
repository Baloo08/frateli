import { z } from "zod";

export const TRAP_TYPES = [
  "anacronismo",
  "absoluto",
  "causa_invertida",
  "fuera_de_contexto",
] as const;

export type TrapType = (typeof TRAP_TYPES)[number];

export const trapTypeSchema = z.enum(TRAP_TYPES);

export interface DistractorAutopsyEntry {
  trapType: TrapType;
  reasonEs: string;
  reasonEn: string;
}

export const distractorAutopsyEntrySchema = z.object({
  trapType: trapTypeSchema,
  reasonEs: z.string().min(1),
  reasonEn: z.string().min(1),
});

export const distractorAutopsyMapSchema = z.record(z.string(), distractorAutopsyEntrySchema);

export interface InterpolatedQuestionStored {
  promptEs: string;
  promptEn: string;
  optionsEs: [string, string, string, string];
  optionsEn: [string, string, string, string];
  correctIndex: number;
  explanationEs: string;
  explanationEn: string;
}

export const interpolatedQuestionSchema = z.object({
  promptEs: z.string().min(1),
  promptEn: z.string().min(1),
  optionsEs: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  optionsEn: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  correctIndex: z.number().int().min(0).max(3),
  explanationEs: z.string().min(1),
  explanationEn: z.string().min(1),
});

export interface InterpolatedQuestionPublic {
  interpolatedAtSec: number;
  promptEs: string;
  promptEn: string;
  optionsEs: string[];
  optionsEn: string[];
}

export interface InterpolatedFeedback {
  correct: boolean;
  selectedIndex: number;
  explanationEs: string;
  explanationEn: string;
}

export interface GuidedNotes101010 {
  context10: {
    es: string[];
    en: string[];
  };
  concepts10: Array<{
    termEs: string;
    termEn: string;
    defEs: string;
    defEn: string;
  }>;
  synthesis10: {
    es: string[];
    en: string[];
  };
}

export const guidedNotesSchema = z.object({
  context10: z.object({
    es: z.array(z.string().min(1)).min(1),
    en: z.array(z.string().min(1)).min(1),
  }),
  concepts10: z
    .array(
      z.object({
        termEs: z.string().min(1),
        termEn: z.string().min(1),
        defEs: z.string().min(1),
        defEn: z.string().min(1),
      })
    )
    .min(1),
  synthesis10: z.object({
    es: z.array(z.string().min(1)).min(1),
    en: z.array(z.string().min(1)).min(1),
  }),
});

export interface WorkedExampleItem {
  id: string;
  titleEs: string;
  titleEn: string;
  contextEs: string;
  contextEn: string;
  questionEs: string;
  questionEn: string;
  steps: Array<{
    titleEs: string;
    titleEn: string;
    detailEs: string;
    detailEn: string;
  }>;
  conclusionEs: string;
  conclusionEn: string;
}

export const workedExamplesSchema = z.array(
  z.object({
    id: z.string().min(1),
    titleEs: z.string().min(1),
    titleEn: z.string().min(1),
    contextEs: z.string().min(1),
    contextEn: z.string().min(1),
    questionEs: z.string().min(1),
    questionEn: z.string().min(1),
    steps: z
      .array(
        z.object({
          titleEs: z.string().min(1),
          titleEn: z.string().min(1),
          detailEs: z.string().min(1),
          detailEn: z.string().min(1),
        })
      )
      .min(1),
    conclusionEs: z.string().min(1),
    conclusionEn: z.string().min(1),
  })
);

export interface PraxisWorkshopConfig {
  mottoEs: string;
  mottoEn: string;
  reflectionPromptEs: string;
  reflectionPromptEn: string;
  espanolPromptEs: string;
  espanolPromptEn: string;
  minWords: number;
  oralChecklistEs: string[];
  oralChecklistEn: string[];
  targetCourseSlug?: string;
}

export const praxisWorkshopSchema = z.object({
  mottoEs: z.string().min(1),
  mottoEn: z.string().min(1),
  reflectionPromptEs: z.string().min(1),
  reflectionPromptEn: z.string().min(1),
  espanolPromptEs: z.string().min(1),
  espanolPromptEn: z.string().min(1),
  minWords: z.number().int().min(1).default(200),
  oralChecklistEs: z.array(z.string().min(1)),
  oralChecklistEn: z.array(z.string().min(1)),
  targetCourseSlug: z.string().min(1).optional(),
});

export interface AxisBreakdownItem {
  axisEs: string;
  axisEn: string;
  total: number;
  correct: number;
  pct: number;
}

export interface PracticeItemFeedback {
  correct: boolean;
  selectedIndex?: number | null;
  explanationEs: string | null;
  explanationEn: string | null;
  chosenTrap?: DistractorAutopsyEntry | null;
  distractorAutopsy?: Record<string, DistractorAutopsyEntry>;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function projectSafeInterpolatedQuestion(
  raw: unknown,
  interpolatedAtSec: number | null
): InterpolatedQuestionPublic | null {
  if (
    interpolatedAtSec === null ||
    interpolatedAtSec === undefined ||
    typeof interpolatedAtSec !== "number" ||
    !Number.isFinite(interpolatedAtSec) ||
    interpolatedAtSec < 0
  ) {
    return null;
  }

  const parsed = interpolatedQuestionSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  return {
    interpolatedAtSec,
    promptEs: parsed.data.promptEs,
    promptEn: parsed.data.promptEn,
    optionsEs: [...parsed.data.optionsEs],
    optionsEn: [...parsed.data.optionsEn],
  };
}

export function projectInterpolatedFeedback(
  raw: unknown,
  answered: boolean,
  answerIndex: number | null
): InterpolatedFeedback | null {
  if (!answered || answerIndex === null || answerIndex === undefined) {
    return null;
  }
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) {
    return null;
  }

  const parsed = interpolatedQuestionSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  return {
    correct: answerIndex === parsed.data.correctIndex,
    selectedIndex: answerIndex,
    explanationEs: parsed.data.explanationEs,
    explanationEn: parsed.data.explanationEn,
  };
}

export function getTrapLabel(
  trap: TrapType,
  locale: "es" | "en"
): { label: string; description: string } {
  const labels: Record<
    TrapType,
    { es: { label: string; description: string }; en: { label: string; description: string } }
  > = {
    anacronismo: {
      es: {
        label: "Anacronismo",
        description:
          "Ubica hechos, leyes o instituciones en una época histórica distinta a aquella en que ocurrieron.",
      },
      en: {
        label: "Anachronism",
        description:
          "Places events, laws, or institutions in a historical period different from when they occurred.",
      },
    },
    absoluto: {
      es: {
        label: "Absoluto",
        description:
          "Emplea generalizaciones extremas («siempre», «nunca», «todos», «ninguno») que omiten matices históricos.",
      },
      en: {
        label: "Absolute claim",
        description:
          "Uses extreme generalizations (\"always\", \"never\", \"all\", \"none\") that overlook historical nuance.",
      },
    },
    causa_invertida: {
      es: {
        label: "Causa invertida",
        description:
          "Confunde el origen con la consecuencia e invierte la relación histórica de causa y efecto.",
      },
      en: {
        label: "Inverted causality",
        description:
          "Confuses cause with consequence, reversing the historical cause-and-effect relationship.",
      },
    },
    fuera_de_contexto: {
      es: {
        label: "Fuera de contexto",
        description:
          "Introduce datos o procesos que pueden ser ciertos en otro ámbito, pero son ajenos al caso consultado.",
      },
      en: {
        label: "Out of context",
        description:
          "Introduces facts that may apply elsewhere, but do not belong to the historical question asked.",
      },
    },
  };

  return labels[trap][locale];
}

export function computeAxisBreakdown(
  items: Array<{ axisEs: string | null; axisEn: string | null; correct: boolean }>
): AxisBreakdownItem[] {
  const groups = new Map<
    string,
    { axisEs: string; axisEn: string; total: number; correct: number }
  >();

  for (const item of items) {
    const axisEs = item.axisEs?.trim() || "General";
    const axisEn = item.axisEn?.trim() || "General";
    const key = `${axisEs}||${axisEn}`;
    const existing = groups.get(key);
    if (existing) {
      existing.total += 1;
      if (item.correct) existing.correct += 1;
    } else {
      groups.set(key, {
        axisEs,
        axisEn,
        total: 1,
        correct: item.correct ? 1 : 0,
      });
    }
  }

  return Array.from(groups.values()).map((g) => ({
    axisEs: g.axisEs,
    axisEn: g.axisEn,
    total: g.total,
    correct: g.correct,
    pct: g.total > 0 ? Math.round((g.correct / g.total) * 100) : 0,
  }));
}
