import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { React: typeof React }).React = React;

const {
  mockQuery,
  mockWithTransaction,
  mockRequireApiAuth,
  mockGetCurrentUser,
  mockRequireUser,
  mockCreateSession,
  mockCheckRateLimit,
  mockLogAudit,
  mockRecalculate,
  mockLessonBelongsToCourse,
  mockCanAccessCourseAsStudent,
  mockGetLocale,
  mockGetLessonInteractiveResources,
  mockListInteractiveResources,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockWithTransaction: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockRequireUser: vi.fn(),
  mockCreateSession: vi.fn(async () => "sess-token-1"),
  mockCheckRateLimit: vi.fn(async () => true),
  mockLogAudit: vi.fn(async () => undefined),
  mockRecalculate: vi.fn(async () => ({
    progressPct: 100,
    finalGradePct: 80,
    completedCourse: false,
    certificate: null,
  })),
  mockLessonBelongsToCourse: vi.fn(async () => true),
  mockCanAccessCourseAsStudent: vi.fn(async () => true),
  mockGetLocale: vi.fn(async (pref?: "es" | "en" | null): Promise<"es" | "en"> => pref ?? "es"),
  mockGetLessonInteractiveResources: vi.fn(async () => []),
  mockListInteractiveResources: vi.fn(async () => []),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  forbidden: vi.fn(() => {
    throw new Error("NEXT_FORBIDDEN");
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("../db", () => ({
  query: mockQuery,
  withTransaction: mockWithTransaction,
}));

vi.mock("../auth", async () => {
  const actual = await vi.importActual<typeof import("../auth")>("../auth");
  return {
    ...actual,
    requireApiAuth: mockRequireApiAuth,
    getCurrentUser: mockGetCurrentUser,
    requireUser: mockRequireUser,
    createSession: mockCreateSession,
  };
});

vi.mock("../redis", () => ({
  checkRateLimit: mockCheckRateLimit,
  invalidateUserRbacCache: vi.fn(async () => undefined),
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../progress", async () => {
  const actual = await vi.importActual<typeof import("../progress")>("../progress");
  return {
    ...actual,
    recalculateEnrollmentAndMaybeIssueCertificate: mockRecalculate,
  };
});

vi.mock("../permissions", () => ({
  lessonBelongsToCourse: mockLessonBelongsToCourse,
  canAccessCourseAsStudent: mockCanAccessCourseAsStudent,
}));

vi.mock("../interactive-resources", () => ({
  getLessonInteractiveResources: mockGetLessonInteractiveResources,
  listInteractiveResources: mockListInteractiveResources,
}));

vi.mock("../storage", () => ({
  getActiveStorageDriver: vi.fn(() => "local"),
  getSignedReadUrl: vi.fn(async (key: string) => `/api/media/${key}`),
}));

vi.mock("@/i18n", async () => {
  const format = await import("@/i18n/format");
  return {
    ...format,
    getLocale: mockGetLocale,
  };
});

import {
  computeAxisBreakdown,
  countWords,
  getTrapLabel,
  projectInterpolatedFeedback,
  projectSafeInterpolatedQuestion,
  TRAP_TYPES,
  type TrapType,
} from "../nous";
import { POST as videoDilemmaPost } from "../../app/api/learn/video-dilemma/route";
import { POST as progressPost } from "../../app/api/learn/progress/route";
import { POST as submitAssessmentPost } from "../../app/api/learn/assessments/[id]/submit/route";
import { POST as registerPost } from "../../app/api/auth/register/route";
import { POST as acceptInvitePost } from "../../app/api/auth/accept-invite/route";
import { POST as checkoutPost } from "../../app/api/checkout/route";
import StudentCoursePage from "../../app/learn/courses/[id]/page";
import HomePage from "../../app/page";
import PrivacidadPage from "../../app/privacidad/page";
import CheckoutPage from "../../app/checkout/page";
import PlaybookPage from "../../app/playbook/page";
import { AppShell } from "../../components/AppShell";
import { CheckoutForm } from "../../components/CheckoutForm";
import { InviteAcceptForm } from "../../components/InviteAcceptForm";
import { Consent8968Field } from "../../components/LegalDisclaimers";
import { NousVideoPlayer } from "../../components/NousVideoPlayer";
import { NousPraxisWorkshop } from "../../components/NousPraxisWorkshop";
import { StudentCourseClient } from "../../components/StudentCourseClient";

const PROJECT_ROOT = path.resolve(__dirname, "../../..");

const COURSE_ID = "20000000-0000-4000-8000-000000000010";
const COURSE_4_ID = "20000000-0000-4000-8000-000000000011";
const MODULE_ID = "21000000-0000-4000-8000-000000000010";
const LESSON_STAGE_2_ID = "22000000-0000-4000-8000-000000000012";
const LESSON_STAGE_6_ID = "22000000-0000-4000-8000-000000000016";
const ASSESSMENT_ID = "23000000-0000-4000-8000-000000000010";
const ENROLLMENT_ID = "33000000-0000-4000-8000-000000000010";
const SUBMISSION_ID = "44000000-0000-4000-8000-000000000010";
const STUDENT_ID = "10000000-0000-4000-8000-000000000003";
const TEACHER_ID = "10000000-0000-4000-8000-000000000002";

const ACTIVE_STUDENT = {
  id: STUDENT_ID,
  email: "estudiante@frateli.edu",
  fullName: "Carlos Navarro",
  role: "student" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: false,
  storageQuotaBytes: 0,
  timeZone: "America/Costa_Rica",
};

const SAMPLE_INTERPOLATED_STORED = {
  promptEs: "¿Qué garantizó el Pacto de Concordia de 1821?",
  promptEn: "What did the 1821 Pact of Concord guarantee?",
  optionsEs: [
    "Poder militar vitalicio",
    "Junta civil colegiada y rotativa",
    "Garantías Sociales de 1943",
    "Anexión a Nueva Granada",
  ],
  optionsEn: [
    "Lifelong military rule",
    "Civilian collegiate rotating junta",
    "1943 Social Guarantees",
    "Annexation to New Granada",
  ],
  correctIndex: 1,
  explanationEs: "SECRETO_EXPLICACION_NO_EXPONER_ANTES_DE_RESPONDER",
  explanationEn: "SECRET_EXPLANATION_DO_NOT_LEAK_BEFORE_SUBMIT",
};

function makeWords(count: number): string {
  return Array.from({ length: count }, (_, i) => `palabra${i + 1}`).join(" ");
}

function hexRelativeLuminance(hex: string): number {
  const clean = hex.replace("#", "").trim();
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = parseInt(clean.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = hexRelativeLuminance(hexA);
  const lb = hexRelativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function parseCssTokens(block: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const regex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("Nous-STEAM Pedagogy, Zero Answer Leakage, Costa Rica Compliance & Mobile WCAG", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLocale.mockImplementation(async (pref?: "es" | "en" | null) => pref ?? "es");
    mockWithTransaction.mockImplementation(
      async (fn: (client: { query: typeof mockQuery }) => Promise<unknown>) =>
        fn({ query: mockQuery })
    );
  });

  // =========================================================================
  // 1. ZERO is_correct / correctIndex / distractor_autopsy_json LEAKAGE
  // =========================================================================
  describe("1. Zero answer / is_correct / distractor_autopsy leakage before submission", () => {
    it("projectSafeInterpolatedQuestion & projectInterpolatedFeedback strip correctIndex and is_correct and return null when unanswered", () => {
      expect(projectSafeInterpolatedQuestion(SAMPLE_INTERPOLATED_STORED, null)).toBeNull();
      expect(projectSafeInterpolatedQuestion(SAMPLE_INTERPOLATED_STORED, -1)).toBeNull();
      expect(projectSafeInterpolatedQuestion({ bad: true }, 15)).toBeNull();

      const safeQ = projectSafeInterpolatedQuestion(SAMPLE_INTERPOLATED_STORED, 15);
      expect(safeQ).not.toBeNull();
      expect(safeQ?.interpolatedAtSec).toBe(15);
      expect(safeQ?.optionsEs).toHaveLength(4);
      expect(safeQ?.optionsEn).toHaveLength(4);
      expect(safeQ).not.toHaveProperty("correctIndex");
      expect(safeQ).not.toHaveProperty("is_correct");
      expect(safeQ).not.toHaveProperty("explanationEs");
      expect(safeQ).not.toHaveProperty("explanationEn");

      expect(projectInterpolatedFeedback(SAMPLE_INTERPOLATED_STORED, false, null)).toBeNull();
      expect(projectInterpolatedFeedback(SAMPLE_INTERPOLATED_STORED, false, 1)).toBeNull();
      expect(projectInterpolatedFeedback(SAMPLE_INTERPOLATED_STORED, true, null)).toBeNull();

      const fb = projectInterpolatedFeedback(SAMPLE_INTERPOLATED_STORED, true, 1);
      expect(fb).toEqual({
        correct: true,
        selectedIndex: 1,
        explanationEs: SAMPLE_INTERPOLATED_STORED.explanationEs,
        explanationEn: SAMPLE_INTERPOLATED_STORED.explanationEn,
      });
      expect(fb).not.toHaveProperty("correctIndex");
      expect(fb).not.toHaveProperty("is_correct");
    });

    it("POST /api/learn/video-dilemma enforces enrollment & lesson ownership, evaluates server-side, and omits correctIndex/is_correct", async () => {
      // Unenrolled student -> 403
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      const res403 = await videoDilemmaPost(
        new NextRequest("http://localhost/api/learn/video-dilemma", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_2_ID,
            selectedIndex: 1,
          }),
        })
      );
      expect(res403.status).toBe(403);

      // Lesson outside course -> 403
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery.mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 });
      mockLessonBelongsToCourse.mockResolvedValueOnce(false);
      const foreignRes = await videoDilemmaPost(
        new NextRequest("http://localhost/api/learn/video-dilemma", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_2_ID,
            selectedIndex: 1,
          }),
        })
      );
      expect(foreignRes.status).toBe(403);

      // Incorrect choice -> 200 { ok: true, correct: false, unlocked: true }, no correctIndex / is_correct
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ interpolated_question_json: SAMPLE_INTERPOLATED_STORED }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      mockLessonBelongsToCourse.mockResolvedValueOnce(true);

      const wrongRes = await videoDilemmaPost(
        new NextRequest("http://localhost/api/learn/video-dilemma", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_2_ID,
            selectedIndex: 0,
          }),
        })
      );
      expect(wrongRes.status).toBe(200);
      const wrongJson = (await wrongRes.json()) as Record<string, unknown>;
      expect(wrongJson.ok).toBe(true);
      expect(wrongJson.correct).toBe(false);
      expect(wrongJson.selectedIndex).toBe(0);
      expect(wrongJson.unlocked).toBe(true);
      expect(wrongJson).not.toHaveProperty("correctIndex");
      expect(wrongJson).not.toHaveProperty("is_correct");

      // Correct choice -> 200 { ok: true, correct: true, unlocked: true }
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ interpolated_question_json: SAMPLE_INTERPOLATED_STORED }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      mockLessonBelongsToCourse.mockResolvedValueOnce(true);

      const okRes = await videoDilemmaPost(
        new NextRequest("http://localhost/api/learn/video-dilemma", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_2_ID,
            selectedIndex: 1,
          }),
        })
      );
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as Record<string, unknown>;
      expect(okJson.correct).toBe(true);
      expect(okJson.unlocked).toBe(true);
      expect(okJson).not.toHaveProperty("correctIndex");
      expect(okJson).not.toHaveProperty("is_correct");
    });

    it("POST /api/learn/assessments/[id]/submit enforces 70/100 MEP threshold in graded mode (without autopsy) and returns all 4 traps in practice mode", async () => {
      // 1. Graded mode: 69/100 fails, 70/100 passes, axisBreakdown included, itemFeedback omitted
      const runGraded = async (earnedPoints: number) => {
        mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
        mockQuery
          .mockResolvedValueOnce({
            rows: [
              {
                id: ASSESSMENT_ID,
                course_id: COURSE_ID,
                assessment_type: "graded",
                passing_score_pct: "70.00",
                max_attempts: 3,
              },
            ],
            rowCount: 1,
          })
          .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
          .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // FOR UPDATE
          .mockResolvedValueOnce({ rows: [{ max_attempt: "0", count: "0" }], rowCount: 1 })
          .mockResolvedValueOnce({
            rows: [
              {
                id: "q-pass",
                question_type: "single_choice",
                options_json: { es: ["A", "B", "C", "D"], en: ["A", "B", "C", "D"] },
                correct_answer_json: 0,
                explanation_es: "Exp",
                explanation_en: "Exp",
                points: String(earnedPoints),
                thematic_axis_es: "Estado Liberal",
                thematic_axis_en: "Liberal State",
                distractor_autopsy_json: {
                  "1": { trapType: "anacronismo", reasonEs: "R1", reasonEn: "R1" },
                },
              },
              {
                id: "q-miss",
                question_type: "single_choice",
                options_json: { es: ["A", "B", "C", "D"], en: ["A", "B", "C", "D"] },
                correct_answer_json: 0,
                explanation_es: "Exp",
                explanation_en: "Exp",
                points: String(100 - earnedPoints),
                thematic_axis_es: "Garantías Sociales",
                thematic_axis_en: "Social Guarantees",
                distractor_autopsy_json: {
                  "2": { trapType: "absoluto", reasonEs: "R2", reasonEn: "R2" },
                },
              },
            ],
            rowCount: 2,
          })
          .mockResolvedValueOnce({ rows: [{ id: SUBMISSION_ID }], rowCount: 1 })
          .mockResolvedValueOnce({ rows: [], rowCount: 1 });

        const res = await submitAssessmentPost(
          new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
            method: "POST",
            body: JSON.stringify({ answers: { "q-pass": 0, "q-miss": 2 } }),
          }),
          { params: Promise.resolve({ id: ASSESSMENT_ID }) }
        );
        expect(res.status).toBe(200);
        return (await res.json()) as Record<string, unknown>;
      };

      const fail69 = await runGraded(69);
      expect(fail69.finalScorePct).toBe(69);
      expect(fail69.passed).toBe(false);
      expect(fail69.itemFeedback).toBeUndefined();
      expect(Array.isArray(fail69.axisBreakdown)).toBe(true);

      const pass70 = await runGraded(70);
      expect(pass70.finalScorePct).toBe(70);
      expect(pass70.passed).toBe(true);
      expect(pass70.itemFeedback).toBeUndefined();
      expect(pass70.axisBreakdown).toEqual([
        { axisEs: "Estado Liberal", axisEn: "Liberal State", total: 1, correct: 1, pct: 100 },
        {
          axisEs: "Garantías Sociales",
          axisEn: "Social Guarantees",
          total: 1,
          correct: 0,
          pct: 0,
        },
      ]);

      // 2. Practice mode: returns chosenTrap & distractorAutopsy for all 4 traps post-submission
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: ASSESSMENT_ID,
              course_id: COURSE_ID,
              assessment_type: "practice",
              passing_score_pct: "70.00",
              max_attempts: 99,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ max_attempt: "0", count: "0" }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: TRAP_TYPES.map((trap, i) => ({
            id: `q-${trap}`,
            question_type: "single_choice",
            options_json: { es: ["Op0", "Op1", "Op2", "Op3"], en: ["Op0", "Op1", "Op2", "Op3"] },
            correct_answer_json: 0,
            explanation_es: `Explicación ${i}`,
            explanation_en: `Explanation ${i}`,
            points: "25",
            thematic_axis_es: "Construcción Civilista",
            thematic_axis_en: "Civic State-Building",
            distractor_autopsy_json: {
              "1": {
                trapType: trap,
                reasonEs: `Motivo ${trap}`,
                reasonEn: `Reason ${trap}`,
              },
            },
          })),
          rowCount: 4,
        })
        .mockResolvedValueOnce({ rows: [{ id: SUBMISSION_ID }], rowCount: 1 });

      const practiceRes = await submitAssessmentPost(
        new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
          method: "POST",
          body: JSON.stringify({
            answers: {
              "q-anacronismo": 1,
              "q-absoluto": 1,
              "q-causa_invertida": 1,
              "q-fuera_de_contexto": 1,
            },
          }),
        }),
        { params: Promise.resolve({ id: ASSESSMENT_ID }) }
      );
      expect(practiceRes.status).toBe(200);
      const practiceJson = (await practiceRes.json()) as {
        finalScorePct: number;
        passed: boolean;
        itemFeedback: Record<
          string,
          {
            correct: boolean;
            chosenTrap?: { trapType: TrapType };
            distractorAutopsy?: Record<string, { trapType: TrapType }>;
          }
        >;
      };
      expect(practiceJson.finalScorePct).toBe(0);
      expect(practiceJson.passed).toBe(false);
      for (const trap of TRAP_TYPES) {
        const fb = practiceJson.itemFeedback[`q-${trap}`];
        expect(fb.correct).toBe(false);
        expect(fb.chosenTrap?.trapType).toBe(trap);
        expect(fb.distractorAutopsy?.["1"]?.trapType).toBe(trap);
        expect(getTrapLabel(trap, "es").label.length).toBeGreaterThan(0);
        expect(getTrapLabel(trap, "en").label.length).toBeGreaterThan(0);
      }

      expect(
        computeAxisBreakdown([
          { axisEs: "Eje A", axisEn: "Axis A", correct: true },
          { axisEs: "Eje A", axisEn: "Axis A", correct: false },
        ])
      ).toEqual([{ axisEs: "Eje A", axisEn: "Axis A", total: 2, correct: 1, pct: 50 }]);
    });

    it("src/app/learn/courses/[id]/page.tsx SQL & SSR output never leak correct_answer_json, correctIndex, is_correct, or distractor_autopsy_json before submission", async () => {
      const pageSrc = fs.readFileSync(
        path.join(PROJECT_ROOT, "src/app/learn/courses/[id]/page.tsx"),
        "utf8"
      );
      const questionSelectMatch = pageSrc.match(
        /`SELECT[^`]*FROM\s+assessment_questions\s+WHERE[^`]*`/i
      );
      expect(questionSelectMatch).not.toBeNull();
      const questionSelectSql = questionSelectMatch?.[0] ?? "";
      expect(questionSelectSql).not.toMatch(/correct_answer_json/i);
      expect(questionSelectSql).not.toMatch(/distractor_autopsy_json/i);
      expect(questionSelectSql).not.toMatch(/explanation_es|explanation_en/i);

      mockRequireUser.mockResolvedValueOnce(ACTIVE_STUDENT);
      mockCanAccessCourseAsStudent.mockResolvedValueOnce(true);
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: COURSE_ID,
              slug: "historia-y-valores-mep",
              title_es: "Historia y Valores",
              title_en: "History and Values",
              passing_grade_pct: "70.00",
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: ENROLLMENT_ID,
              progress_pct: "0",
              final_grade_pct: null,
              status: "active",
              assessment_time_multiplier: "1",
              assessment_untimed: false,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: MODULE_ID,
              title_es: "Unidad 1",
              title_en: "Unit 1",
              sort_order: 0,
              nous_enabled: true,
              nous_metadata_json: {},
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: LESSON_STAGE_2_ID,
              module_id: MODULE_ID,
              lesson_type: "video",
              title_es: "Etapa 2: Micro-cápsula",
              title_en: "Stage 2: Micro-capsule",
              content_md_es: "Contenido",
              content_md_en: "Content",
              support_md_es: null,
              support_md_en: null,
              visual_aids_json: [],
              content_locale: "es",
              video_asset_id: null,
              nous_stage: 2,
              external_video_url: "/media/historia-valores-nepsis.mp4",
              external_vtt_es_url: "/media/historia-valores-nepsis.es.vtt",
              external_vtt_en_url: "/media/historia-valores-nepsis.en.vtt",
              interpolated_at_sec: 15,
              interpolated_question_json: SAMPLE_INTERPOLATED_STORED,
              guided_notes_json: null,
              worked_examples_json: null,
              praxis_workshop_json: null,
              mp4_fallback_key: null,
              vtt_es_key: null,
              vtt_en_key: null,
              storage_driver: null,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: ASSESSMENT_ID,
              lesson_id: LESSON_STAGE_2_ID,
              assessment_type: "practice",
              title_es: "Práctica",
              title_en: "Practice",
              passing_score_pct: "70.00",
              time_limit_min: null,
              max_attempts: 99,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // calendar
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // interactive counts
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // lesson_progress (unanswered!)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // lesson_resources
        .mockResolvedValueOnce({
          rows: [
            {
              id: "q-1",
              question_type: "single_choice",
              prompt_es: "¿Qué ocurrió en 1821?",
              prompt_en: "What happened in 1821?",
              options_json: { es: ["A", "B", "C", "D"], en: ["A", "B", "C", "D"] },
              thematic_axis_es: "Construcción Civilista",
              thematic_axis_en: "Civic State-Building",
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ count: "0" }], rowCount: 1 });

      const element = await StudentCoursePage({
        params: Promise.resolve({ id: COURSE_ID }),
        searchParams: Promise.resolve({ lessonId: LESSON_STAGE_2_ID }),
      });
      const html = renderToStaticMarkup(element);

      expect(html).not.toContain("correct_answer_json");
      expect(html).not.toContain("correctIndex");
      expect(html).not.toContain("is_correct");
      expect(html).not.toContain("distractor_autopsy_json");
      expect(html).not.toContain(SAMPLE_INTERPOLATED_STORED.explanationEs);
      expect(html).not.toContain(SAMPLE_INTERPOLATED_STORED.explanationEn);
    });
  });

  // =========================================================================
  // 2. COSTA RICA LEGAL COMPLIANCE (R3)
  // =========================================================================
  describe("2. Costa Rica legal compliance (Ley N.° 8968, PRODHAB, ARCO <= 5d, MEP/DGEC/TSE)", () => {
    it("POST /api/auth/register and /api/auth/accept-invite reject consent8968: false (400) and accept true", async () => {
      // Register rejected when consent8968: false (zero DB queries executed)
      const regBlocked = await registerPost(
        new NextRequest("http://localhost/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            fullName: "Ana Mora",
            email: "ana@frateli.edu",
            password: "StrongPassword123!",
            preferredLocale: "es",
            consent8968: false,
          }),
        })
      );
      expect(regBlocked.status).toBe(400);
      expect((await regBlocked.json()).code).toBe("consent_required");
      expect(mockQuery).not.toHaveBeenCalled();

      // Register accepted when consent8968: true (201)
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ id: STUDENT_ID }], rowCount: 1 });
      const regOk = await registerPost(
        new NextRequest("http://localhost/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            fullName: "Ana Mora",
            email: "ana@frateli.edu",
            password: "StrongPassword123!",
            preferredLocale: "es",
            consent8968: true,
          }),
        })
      );
      expect(regOk.status).toBe(201);
      expect(String(mockQuery.mock.calls[1]?.[0])).toContain("consent_8968_accepted_at");

      // Accept-invite rejected when consent8968: false
      const invBlocked = await acceptInvitePost(
        new NextRequest("http://localhost/api/auth/accept-invite", {
          method: "POST",
          body: JSON.stringify({
            token: "a".repeat(24),
            password: "StrongPassword123!",
            consent8968: false,
          }),
        })
      );
      expect(invBlocked.status).toBe(400);
      expect((await invBlocked.json()).code).toBe("consent_required");

      // Accept-invite accepted when consent8968: true (200)
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ id: TEACHER_ID, role: "teacher", invite_expires_at: new Date(Date.now() + 60_000) }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      const invOk = await acceptInvitePost(
        new NextRequest("http://localhost/api/auth/accept-invite", {
          method: "POST",
          body: JSON.stringify({
            token: "a".repeat(24),
            password: "StrongPassword123!",
            consent8968: true,
          }),
        })
      );
      expect(invOk.status).toBe(200);
    });

    it("POST /api/checkout requires consent8968: true, checks published courses first (404), returns 409 on duplicate email, and enrolls valid guests (201)", async () => {
      // 1. Missing or false consent -> 400
      mockGetCurrentUser.mockResolvedValueOnce(null);
      const noConsent = await checkoutPost(
        new NextRequest("http://localhost/api/checkout", {
          method: "POST",
          body: JSON.stringify({
            courseIds: [COURSE_ID],
            consent8968: false,
            fullName: "Luis Solís",
            email: "luis@frateli.edu",
            password: "Password123!",
          }),
        })
      );
      expect(noConsent.status).toBe(400);
      expect((await noConsent.json()).code).toBe("consent_required");
      expect(mockQuery).not.toHaveBeenCalled();

      // 2. Unpublished / missing course -> 404 BEFORE user creation
      mockGetCurrentUser.mockResolvedValueOnce(null);
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      const missingCourse = await checkoutPost(
        new NextRequest("http://localhost/api/checkout", {
          method: "POST",
          body: JSON.stringify({
            courseIds: [COURSE_ID],
            consent8968: true,
            fullName: "Luis Solís",
            email: "luis@frateli.edu",
            password: "Password123!",
          }),
        })
      );
      expect(missingCourse.status).toBe(404);
      expect(mockWithTransaction).not.toHaveBeenCalled();

      // 3. Duplicate guest email -> 409
      mockGetCurrentUser.mockResolvedValueOnce(null);
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: COURSE_ID }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ "?column?": 1 }], rowCount: 1 });
      const dupEmail = await checkoutPost(
        new NextRequest("http://localhost/api/checkout", {
          method: "POST",
          body: JSON.stringify({
            courseIds: [COURSE_ID],
            consent8968: true,
            fullName: "Luis Solís",
            email: "estudiante@frateli.edu",
            password: "Password123!",
          }),
        })
      );
      expect(dupEmail.status).toBe(409);
      expect((await dupEmail.json()).code).toBe("email_exists");

      // 4. Valid guest checkout -> 201 + user + enrollments + session
      mockGetCurrentUser.mockResolvedValueOnce(null);
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: COURSE_ID }, { id: COURSE_4_ID }], rowCount: 2 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ id: STUDENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      const okGuest = await checkoutPost(
        new NextRequest("http://localhost/api/checkout", {
          method: "POST",
          body: JSON.stringify({
            courseIds: [COURSE_ID, COURSE_4_ID],
            consent8968: true,
            fullName: "Luis Solís",
            email: "nuevo@frateli.edu",
            password: "Password123!",
            preferredLocale: "es",
          }),
        })
      );
      expect(okGuest.status).toBe(201);
      const guestJson = (await okGuest.json()) as {
        ok: boolean;
        enrolledCourseIds: string[];
        redirectTo: string;
      };
      expect(guestJson.ok).toBe(true);
      expect(guestJson.enrolledCourseIds).toEqual([COURSE_ID, COURSE_4_ID]);
      expect(guestJson.redirectTo).toBe(`/learn/courses/${COURSE_ID}`);
      expect(mockCreateSession).toHaveBeenCalledTimes(1);
    });

    it("Registration forms render unchecked #consent-8968 with noValidate and client block; /privacidad & MEP/DGEC/TSE disclaimers render across Footer, Landing, Checkout, Playbook", async () => {
      // Consent8968Field unchecked by default
      const consentHtml = renderToStaticMarkup(
        React.createElement(Consent8968Field, {
          locale: "es",
          checked: false,
          onChange: () => undefined,
        })
      );
      expect(consentHtml).toContain('id="consent-8968"');
      expect(consentHtml).toContain('name="consent8968"');
      expect(consentHtml).not.toMatch(/<input[^>]*checked=/i);
      expect(consentHtml).toContain("Ley N.° 8968");
      expect(consentHtml).toContain("PRODHAB");
      expect(consentHtml).toContain("/privacidad");

      // CheckoutForm & InviteAcceptForm render noValidate + unchecked #consent-8968
      const checkoutFormHtml = renderToStaticMarkup(
        React.createElement(CheckoutForm, {
          locale: "es",
          courses: [
            {
              id: COURSE_ID,
              slug: "historia-y-valores-mep",
              titleEs: "Historia y Valores",
              titleEn: "History and Values",
              descriptionEs: "Desc",
              descriptionEn: "Desc",
              passingGradePct: "70.00",
              alreadyEnrolled: false,
            },
          ],
          initialSelectedCourseIds: [COURSE_ID],
          currentUser: null,
        })
      );
      expect(checkoutFormHtml).toMatch(/novalidate/i);
      expect(checkoutFormHtml).toContain('id="consent-8968"');

      const inviteFormHtml = renderToStaticMarkup(
        React.createElement(InviteAcceptForm, {
          token: "tok-demo-1234567890",
          locale: "en",
        })
      );
      expect(inviteFormHtml).toMatch(/novalidate/i);
      expect(inviteFormHtml).toContain('id="consent-8968"');
      expect(inviteFormHtml).toContain("Law No. 8968");

      // LoginForm register mode blocks fetch when consent8968 is unchecked
      const loginSrc = fs.readFileSync(
        path.join(PROJECT_ROOT, "src/components/LoginForm.tsx"),
        "utf8"
      );
      expect(loginSrc).toContain("noValidate");
      expect(loginSrc).toContain("Consent8968Field");
      expect(loginSrc).toContain("if (!consent8968)");
      expect(loginSrc.indexOf("if (!consent8968)")).toBeLessThan(loginSrc.indexOf("await fetch("));

      // /privacidad page in ES & EN
      mockGetCurrentUser.mockResolvedValue(null);
      mockGetLocale.mockResolvedValueOnce("es");
      const privEs = renderToStaticMarkup(await PrivacidadPage());
      expect(privEs).toContain("Ley N.° 8968");
      expect(privEs).toContain("PRODHAB");
      expect(privEs).toContain("privacidad@frateli.edu");
      expect(privEs).toContain("&lt;= 5 días hábiles");

      mockGetLocale.mockResolvedValueOnce("en");
      const privEn = renderToStaticMarkup(await PrivacidadPage());
      expect(privEn).toContain("Law No. 8968");
      expect(privEn).toContain("PRODHAB");
      expect(privEn).toContain("&lt;= 5 business days");

      // Mandatory MEP / DGEC / TSE disclaimers in Footer, Landing, Checkout, Playbook
      const shellHtml = renderToStaticMarkup(
        AppShell({
          user: null,
          locale: "es",
          activePortal: "catalog",
          children: React.createElement("div", null, "Body"),
        })
      );
      expect(shellHtml).toContain("<footer");
      expect(shellHtml).toContain("MEP");
      expect(shellHtml).toContain("DGEC");
      expect(shellHtml).toContain("TSE");

      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
      mockGetLocale.mockResolvedValueOnce("es");
      const homeHtml = renderToStaticMarkup(await HomePage());
      expect(homeHtml).toContain("MEP");
      expect(homeHtml).toContain("DGEC");
      expect(homeHtml).toContain("TSE");

      mockGetLocale.mockResolvedValueOnce("es");
      const checkoutPageHtml = renderToStaticMarkup(
        await CheckoutPage({ searchParams: Promise.resolve({}) })
      );
      expect(checkoutPageHtml).toContain("MEP");
      expect(checkoutPageHtml).toContain("DGEC");
      expect(checkoutPageHtml).toContain("TSE");

      mockGetLocale.mockResolvedValueOnce("es");
      const playbookHtml = renderToStaticMarkup(await PlaybookPage());
      expect(playbookHtml).toContain("MEP");
      expect(playbookHtml).toContain("DGEC");
      expect(playbookHtml).toContain("TSE");
    });
  });

  // =========================================================================
  // 3. 6-STAGE NOUS-STEAM PEDAGOGICAL FLOW & CONTENT (R2)
  // =========================================================================
  describe("3. 6-stage Nous-STEAM pedagogical flow, media & model unit content", () => {
    it("006 & 007 migrations define Nous schema, 6 stages for Historia y Valores, all 4 cognitive traps, 70/100 MEP threshold & Taller de Español", () => {
      const m006 = fs.readFileSync(
        path.join(PROJECT_ROOT, "src/db/migrations/006_nous_steam_pedagogy.sql"),
        "utf8"
      );
      for (const col of [
        "consent_8968_accepted_at",
        "nous_enabled",
        "nous_metadata_json",
        "nous_stage",
        "interpolated_at_sec",
        "interpolated_question_json",
        "guided_notes_json",
        "worked_examples_json",
        "praxis_workshop_json",
        "interpolated_answered",
        "praxis_essay_text",
        "thematic_axis_es",
        "distractor_autopsy_json",
      ]) {
        expect(m006).toContain(col);
      }

      const m007 = fs.readFileSync(
        path.join(PROJECT_ROOT, "src/db/migrations/007_nous_historia_valores_unit.sql"),
        "utf8"
      );
      expect(m007).toContain("'historia-y-valores-mep'");
      expect(m007).toContain("'taller-espanol-mep'");
      expect(m007).toContain("70.00");
      expect(m007).toContain('"minWords": 200');
      expect(m007).toContain("Servimos educando");
      expect(m007).toContain("/media/historia-valores-nepsis.mp4");
      expect(m007).toContain("/media/historia-valores-nepsis.es.vtt");
      expect(m007).toContain("/media/historia-valores-nepsis.en.vtt");
      for (const trap of TRAP_TYPES) {
        expect(m007).toContain(`"${trap}"`);
      }
      // 6 stage titles present
      for (let s = 1; s <= 6; s++) {
        expect(m007).toContain(`Etapa ${s}:`);
      }
    });

    it("public/media/historia-valores-nepsis.mp4 is < 1 MB valid faststart MP4 (moov before mdat) and VTT captions span 04:30", () => {
      const mp4Path = path.join(PROJECT_ROOT, "public/media/historia-valores-nepsis.mp4");
      const mp4 = fs.readFileSync(mp4Path);
      expect(mp4.byteLength).toBeGreaterThan(1000);
      expect(mp4.byteLength).toBeLessThan(1_000_000);

      let offset = 0;
      const boxes: string[] = [];
      while (offset + 8 <= mp4.length) {
        const size = mp4.readUInt32BE(offset);
        const type = mp4.subarray(offset + 4, offset + 8).toString("ascii");
        boxes.push(type);
        if (size < 8) break;
        offset += size;
      }
      expect(boxes[0]).toBe("ftyp");
      expect(boxes).toContain("moov");
      expect(boxes).toContain("mdat");
      expect(boxes.indexOf("moov")).toBeLessThan(boxes.indexOf("mdat"));

      const vttEs = fs.readFileSync(
        path.join(PROJECT_ROOT, "public/media/historia-valores-nepsis.es.vtt"),
        "utf8"
      );
      const vttEn = fs.readFileSync(
        path.join(PROJECT_ROOT, "public/media/historia-valores-nepsis.en.vtt"),
        "utf8"
      );
      expect(vttEs.startsWith("WEBVTT")).toBe(true);
      expect(vttEn.startsWith("WEBVTT")).toBe(true);
      expect(vttEs).toContain("00:04:30.000");
      expect(vttEn).toContain("00:04:30.000");
    });

    it("POST /api/learn/progress blocks completion until dilemma is answered and Praxis essay >= 200 words", async () => {
      // 1. praxisSubmit with 199 words -> 400 praxis_min_words
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery.mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 });
      mockLessonBelongsToCourse.mockResolvedValueOnce(true);

      const shortPraxis = await progressPost(
        new NextRequest("http://localhost/api/learn/progress", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_6_ID,
            praxisEssayText: makeWords(199),
            praxisSubmit: true,
            isCompleted: true,
          }),
        })
      );
      expect(shortPraxis.status).toBe(400);
      expect((await shortPraxis.json()).code).toBe("praxis_min_words");

      // 2. isCompleted: true when interpolated_question_json != null and !interpolated_answered -> 400 dilemma_required
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [
            {
              interpolated_question_json: SAMPLE_INTERPOLATED_STORED,
              praxis_workshop_json: null,
              interpolated_answered: false,
              praxis_essay_text: null,
            },
          ],
          rowCount: 1,
        });
      mockLessonBelongsToCourse.mockResolvedValueOnce(true);

      const dilemmaLock = await progressPost(
        new NextRequest("http://localhost/api/learn/progress", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_2_ID,
            watchedSec: 270,
            lastPositionSec: 270,
            isCompleted: true,
          }),
        })
      );
      expect(dilemmaLock.status).toBe(400);
      expect((await dilemmaLock.json()).code).toBe("dilemma_required");

      // 3. isCompleted: true succeeds once dilemma answered & essay >= 200 words -> 200
      mockRequireApiAuth.mockResolvedValueOnce({ user: ACTIVE_STUDENT });
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [
            {
              interpolated_question_json: null,
              praxis_workshop_json: {
                mottoEs: "Servimos educando",
                mottoEn: "We serve by educating",
                reflectionPromptEs: "R",
                reflectionPromptEn: "R",
                espanolPromptEs: "E",
                espanolPromptEn: "E",
                minWords: 200,
                oralChecklistEs: ["Item 1"],
                oralChecklistEn: ["Item 1"],
              },
              interpolated_answered: true,
              praxis_essay_text: null,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      mockLessonBelongsToCourse.mockResolvedValueOnce(true);

      const okComplete = await progressPost(
        new NextRequest("http://localhost/api/learn/progress", {
          method: "POST",
          body: JSON.stringify({
            courseId: COURSE_ID,
            lessonId: LESSON_STAGE_6_ID,
            praxisEssayText: makeWords(200),
            praxisOralChecked: true,
            praxisSubmit: true,
            isCompleted: true,
          }),
        })
      );
      expect(okComplete.status).toBe(200);
      expect((await okComplete.json()).ok).toBe(true);
    });

    it("NousVideoPlayer, NousPraxisWorkshop & StudentCourseClient enforce pause-gate lock, >=200 word live counter, and 6-stage stepper", () => {
      expect(countWords("")).toBe(0);
      expect(countWords("   ")).toBe(0);
      expect(countWords(makeWords(200))).toBe(200);

      const publicQ = projectSafeInterpolatedQuestion(SAMPLE_INTERPOLATED_STORED, 15)!;

      // NousVideoPlayer with answered feedback renders dilemma panel unlocked
      const playerHtml = renderToStaticMarkup(
        React.createElement(NousVideoPlayer, {
          courseId: COURSE_ID,
          lessonId: LESSON_STAGE_2_ID,
          videoUrl: "/media/historia-valores-nepsis.mp4",
          vttUrl: "/media/historia-valores-nepsis.es.vtt",
          contentLocale: "es",
          locale: "es",
          isPreviewer: false,
          interpolatedQuestion: publicQ,
          initialFeedback: projectInterpolatedFeedback(SAMPLE_INTERPOLATED_STORED, true, 1),
          onReportProgress: () => undefined,
        })
      );
      expect(playerHtml).toContain('data-testid="nous-dilemma-panel"');
      expect(playerHtml).toContain("/media/historia-valores-nepsis.mp4");
      expect(playerHtml).toContain('kind="captions"');
      expect(playerHtml).toContain("Desbloqueado");

      // Verify exact interpolatedAtSec pause & clamp logic in NousVideoPlayer source
      const playerSrc = fs.readFileSync(
        path.join(PROJECT_ROOT, "src/components/NousVideoPlayer.tsx"),
        "utf8"
      );
      expect(playerSrc).toContain("el.currentTime >= interpolatedQuestion.interpolatedAtSec");
      expect(playerSrc).toContain("el.pause()");
      expect(playerSrc).toContain("el.currentTime = interpolatedQuestion.interpolatedAtSec");

      // NousPraxisWorkshop: 199 words shows remaining; 200 words shows met + companion Taller de Español
      const praxisConfig = {
        mottoEs: "Servimos educando",
        mottoEn: "We serve by educating",
        reflectionPromptEs: "Reflexión",
        reflectionPromptEn: "Reflection",
        espanolPromptEs: "Ensayo",
        espanolPromptEn: "Essay",
        minWords: 200,
        oralChecklistEs: ["Lee con calma"],
        oralChecklistEn: ["Read calmly"],
        targetCourseSlug: "taller-espanol-mep",
      };
      const praxis199Html = renderToStaticMarkup(
        React.createElement(NousPraxisWorkshop, {
          courseId: COURSE_ID,
          lessonId: LESSON_STAGE_6_ID,
          locale: "es",
          isPreviewer: false,
          isCompleted: false,
          praxis: praxisConfig,
          initialEssayText: makeWords(199),
          companionCourse: {
            id: COURSE_4_ID,
            slug: "taller-espanol-mep",
            titleEs: "Taller de Español",
            titleEn: "Spanish Workshop",
            enrolled: false,
          },
        })
      );
      expect(praxis199Html).toContain("Servimos educando");
      expect(praxis199Html).toContain("199 / 200");
      expect(praxis199Html).toContain("Faltan 1 palabras");
      expect(praxis199Html).toContain("Inscribirme y abrir Taller de Español");

      const praxis200Html = renderToStaticMarkup(
        React.createElement(NousPraxisWorkshop, {
          courseId: COURSE_ID,
          lessonId: LESSON_STAGE_6_ID,
          locale: "es",
          isPreviewer: false,
          isCompleted: false,
          praxis: praxisConfig,
          initialEssayText: makeWords(200),
          companionCourse: {
            id: COURSE_4_ID,
            slug: "taller-espanol-mep",
            titleEs: "Taller de Español",
            titleEn: "Spanish Workshop",
            enrolled: true,
          },
        })
      );
      expect(praxis200Html).toContain("200 / 200");
      expect(praxis200Html).toContain("Requisito cumplido (200 palabras)");
      expect(praxis200Html).toContain(`/learn/courses/${COURSE_4_ID}`);

      // StudentCourseClient locks stages 3..6 when Stage 2 interpolatedQuestion is unanswered
      const clientLockedHtml = renderToStaticMarkup(
        React.createElement(StudentCourseClient, {
          course: {
            id: COURSE_ID,
            title_es: "Historia y Valores",
            title_en: "History and Values",
            passing_grade_pct: "70.00",
          },
          enrollment: {
            id: ENROLLMENT_ID,
            progress_pct: "0",
            final_grade_pct: null,
            status: "active",
          },
          modules: [
            {
              id: MODULE_ID,
              title_es: "Unidad 1",
              title_en: "Unit 1",
              nousEnabled: true,
              nousMetadata: { mottoEs: "Servimos educando" },
            },
          ],
          lessons: [1, 2, 3, 4, 5, 6].map((stage) => ({
            id: `22000000-0000-4000-8000-00000000001${stage}`,
            module_id: MODULE_ID,
            lesson_type: stage === 2 ? "video" : stage === 5 ? "quiz" : "article",
            title_es: `Etapa ${stage}`,
            title_en: `Stage ${stage}`,
            completed: false,
            nousStage: stage,
          })),
          activeLesson: {
            id: LESSON_STAGE_2_ID,
            title: "Etapa 2",
            contentLocale: "es",
            htmlContent: "<p>Video</p>",
            supportHtml: "",
            visualAids: [],
            videoUrl: "/media/historia-valores-nepsis.mp4",
            vttUrl: "/media/historia-valores-nepsis.es.vtt",
            resources: [],
            completed: false,
            nousStage: 2,
            interpolatedQuestion: publicQ,
            interpolatedFeedback: null,
          },
          assessments: [],
          calendarEvents: [],
          locale: "es",
        })
      );
      expect(clientLockedHtml).toContain('data-testid="nous-stepper-nav"');
      expect(clientLockedHtml).toContain("1. Anclaje Nepsis");
      expect(clientLockedHtml).toContain("6. Praxis: Servimos educando");
      // Stage 3..6 buttons must be disabled while dilemma is locked
      expect(clientLockedHtml).toMatch(/disabled=""[^>]*><span>3\. Notas 10-10-10<\/span>/);
      expect(clientLockedHtml).toMatch(
        /disabled=""[^>]*><span>6\. Praxis: Servimos educando<\/span>/
      );
    });
  });

  // =========================================================================
  // 4. UX/UI MOBILE-FIRST, WCAG >= 4.5:1, i18n PARITY & EASYPANEL (R1 / R4)
  // =========================================================================
  describe("4. UX/UI mobile-first CSS, WCAG >= 4.5:1 contrast, i18n parity & EasyPanel hygiene", () => {
    it("globals.css enforces >=16px base font, >=14px controls, >=44px touch targets, overflow-x: clip, badge wrapping & WCAG >=4.5:1 light/dark contrast", () => {
      const css = fs.readFileSync(path.join(PROJECT_ROOT, "src/app/globals.css"), "utf8");

      // Mobile-first reflow & typography assertions
      expect(css).toMatch(/html,\s*body\s*\{[\s\S]*?font-size:\s*16px;/);
      expect(css).toMatch(/html,\s*body\s*\{[\s\S]*?overflow-x:\s*clip;/);
      expect(css).toMatch(/\.badge\s*\{[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/);
      expect(css).toMatch(/\.btn\s*\{[\s\S]*?min-height:\s*44px;/);
      expect(css).toMatch(/\.btn\s*\{[\s\S]*?font-size:\s*0\.9375rem;/);
      expect(css).toMatch(/\.nav-link\s*\{[\s\S]*?min-height:\s*44px;[\s\S]*?font-size:\s*0\.9375rem;/);
      expect(css).toMatch(/\.footer-nav-link\s*\{[\s\S]*?min-height:\s*44px;[\s\S]*?font-size:\s*0\.9375rem;/);
      expect(css).toMatch(/\.nous-step-btn\s*\{[\s\S]*?min-height:\s*44px;[\s\S]*?font-size:\s*0\.9375rem;/);

      const studioIdx = css.indexOf('[data-theme="studio"]');
      expect(studioIdx).toBeGreaterThan(0);
      const lightTokens = parseCssTokens(css.slice(0, studioIdx));
      const darkTokens = parseCssTokens(css.slice(studioIdx));

      // Light theme >= 4.5:1 text pairs
      const lightPairs: Array<[string, string]> = [
        [lightTokens["--text-primary"], lightTokens["--bg-surface"]],
        [lightTokens["--text-primary"], lightTokens["--bg-page"]],
        [lightTokens["--text-secondary"], lightTokens["--bg-surface"]],
        [lightTokens["--text-secondary"], lightTokens["--bg-page"]],
        [lightTokens["--text-muted"], lightTokens["--bg-surface"]],
        [lightTokens["--text-muted"], lightTokens["--bg-muted"]],
        [lightTokens["--brand-text"], lightTokens["--brand"]],
        [lightTokens["--guide-text"], lightTokens["--guide-bg"]],
        [lightTokens["--success"], lightTokens["--bg-surface"]],
        [lightTokens["--danger"], lightTokens["--bg-surface"]],
      ];
      for (const [fg, bg] of lightPairs) {
        expect(fg).toMatch(/^#[0-9a-f]{6}$/i);
        expect(bg).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }

      // Dark [data-theme="studio"] >= 4.5:1 text pairs
      const darkPairs: Array<[string, string]> = [
        [darkTokens["--text-primary"], darkTokens["--bg-surface"]],
        [darkTokens["--text-primary"], darkTokens["--bg-page"]],
        [darkTokens["--text-secondary"], darkTokens["--bg-surface"]],
        [darkTokens["--text-secondary"], darkTokens["--bg-page"]],
        [darkTokens["--text-muted"], darkTokens["--bg-surface"]],
        [darkTokens["--brand-text"], darkTokens["--brand"]],
        [darkTokens["--guide-text"], darkTokens["--guide-bg"]],
      ];
      for (const [fg, bg] of darkPairs) {
        expect(fg).toMatch(/^#[0-9a-f]{6}$/i);
        expect(bg).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("messages/es.json and messages/en.json have 100% leaf-key parity and non-empty strings", () => {
      const es = JSON.parse(
        fs.readFileSync(path.join(PROJECT_ROOT, "messages/es.json"), "utf8")
      ) as Record<string, unknown>;
      const en = JSON.parse(
        fs.readFileSync(path.join(PROJECT_ROOT, "messages/en.json"), "utf8")
      ) as Record<string, unknown>;

      const esKeys = collectLeafKeys(es);
      const enKeys = collectLeafKeys(en);
      expect(esKeys).toEqual(enKeys);
      expect(esKeys.length).toBeGreaterThan(80);

      const assertNonEmpty = (obj: Record<string, unknown>, lang: string) => {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === "string") {
            expect(v.trim().length, `${lang}.${k} must be non-empty`).toBeGreaterThan(0);
          } else if (v && typeof v === "object") {
            assertNonEmpty(v as Record<string, unknown>, `${lang}.${k}`);
          }
        }
      };
      assertNonEmpty(es, "es");
      assertNonEmpty(en, "en");
    });

    it("Dockerfile and Dockerfile.worker contain zero secret build-time ARG declarations", () => {
      const forbiddenSecrets = [
        "DATABASE_URL",
        "AUTH0_CLIENT_SECRET",
        "AUTH0_SECRET",
        "SESSION_SECRET",
        "INTEGRATION_ENCRYPTION_KEY",
        "SMTP_APP_PASSWORD",
        "S3_SECRET_ACCESS_KEY",
        "GEMINI_API_KEY",
        "GOOGLE_OAUTH_CLIENT_SECRET",
      ];

      for (const fileName of ["Dockerfile", "Dockerfile.worker"]) {
        const content = fs.readFileSync(path.join(PROJECT_ROOT, fileName), "utf8");
        const argLines = content
          .split(/\r?\n/)
          .filter((line) => /^\s*ARG\s+/i.test(line));
        for (const secret of forbiddenSecrets) {
          for (const line of argLines) {
            expect(line).not.toContain(secret);
          }
        }
      }
    });
  });
});
