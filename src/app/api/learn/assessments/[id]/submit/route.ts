import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import * as db from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { recalculateEnrollmentAndMaybeIssueCertificate } from "@/lib/progress";
import {
  computeAxisBreakdown,
  distractorAutopsyMapSchema,
  type AxisBreakdownItem,
  type PracticeItemFeedback,
} from "@/lib/nous";

const uuidSchema = z.string().uuid();

const submitSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
});

function extractBilingualOptions(optionsJson: unknown): { es: string[]; en: string[] } {
  if (Array.isArray(optionsJson)) {
    const arr = optionsJson.map((v) => String(v));
    return { es: arr, en: arr };
  }
  if (optionsJson && typeof optionsJson === "object") {
    const rec = optionsJson as { es?: unknown; en?: unknown };
    return {
      es: Array.isArray(rec.es) ? rec.es.map((v) => String(v)) : [],
      en: Array.isArray(rec.en) ? rec.en.map((v) => String(v)) : [],
    };
  }
  return { es: [], en: [] };
}

function normalizeChoiceValue(val: unknown, optionsJson: unknown): string {
  const { es, en } = extractBilingualOptions(optionsJson);
  if (typeof val === "number" && Number.isInteger(val)) {
    return String(val);
  }
  if (typeof val === "boolean") {
    const target = val ? "true" : "false";
    const alt = val ? "verdadero" : "falso";
    const enIdx = en.findIndex((o) => o.trim().toLowerCase() === target);
    if (enIdx >= 0) return String(enIdx);
    const esIdx = es.findIndex((o) => o.trim().toLowerCase() === alt);
    if (esIdx >= 0) return String(esIdx);
    return target;
  }
  const raw = String(val ?? "").trim();
  if (!raw) {
    return "";
  }
  const lower = raw.toLowerCase();
  const esIdx = es.findIndex((o) => o.trim().toLowerCase() === lower);
  if (esIdx >= 0) return String(esIdx);
  const enIdx = en.findIndex((o) => o.trim().toLowerCase() === lower);
  if (enIdx >= 0) return String(enIdx);
  if (/^\d+$/.test(raw)) {
    return raw;
  }
  return lower;
}

function gradeQuestionAnswer(
  questionType: string,
  given: unknown,
  correctAnswerJson: unknown,
  optionsJson: unknown
): boolean {
  if (given === undefined || given === null) return false;

  if (questionType === "multi_choice") {
    const givenArr = Array.isArray(given) ? given : [given];
    const correctArr = Array.isArray(correctAnswerJson)
      ? correctAnswerJson
      : [correctAnswerJson];

    const normGiven = Array.from(
      new Set(givenArr.map((v) => normalizeChoiceValue(v, optionsJson)))
    ).sort();
    const normCorrect = Array.from(
      new Set(correctArr.map((v) => normalizeChoiceValue(v, optionsJson)))
    ).sort();

    if (normGiven.length === 0 || normGiven.length !== normCorrect.length) {
      return false;
    }
    return normGiven.every((v, idx) => v === normCorrect[idx]);
  }

  if (JSON.stringify(given) === JSON.stringify(correctAnswerJson)) {
    return true;
  }

  const normGiven = normalizeChoiceValue(given, optionsJson);
  const normCorrect = normalizeChoiceValue(correctAnswerJson, optionsJson);
  return normGiven.length > 0 && normGiven === normCorrect;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const { id: assessmentId } = await context.params;
  if (!uuidSchema.safeParse(assessmentId).success) {
    return NextResponse.json({ error: "Invalid assessmentId" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid submission payload" }, { status: 400 });
  }

  const assRes = await db.query<{
    id: string;
    course_id: string;
    assessment_type: "graded" | "practice";
    passing_score_pct: string;
    max_attempts: number;
  }>(
    `SELECT id, course_id, assessment_type, passing_score_pct::text, max_attempts
     FROM assessments
     WHERE id = $1 AND is_published = true`,
    [assessmentId]
  );
  const assessment = assRes.rows[0];
  if (!assessment) return NextResponse.json({ error: "Assessment not found" }, { status: 404 });

  const enrRes = await db.query<{ id: string }>(
    `SELECT e.id
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = $1
       AND e.course_id = $2
       AND e.status <> 'dropped'
       AND c.status IN ('published', 'archived')
     LIMIT 1`,
    [user.id, assessment.course_id]
  );
  const enrollment = enrRes.rows[0];
  if (!enrollment) return NextResponse.json({ error: "Not enrolled" }, { status: 403 });

  type TxResult =
    | { ok: false; errorStatus: number; errorMessage: string }
    | {
        ok: true;
        submissionId: string;
        attemptNo: number;
        earnedAuto: number;
        finalPct: number | null;
        passed: boolean | null;
        hasShortAnswer: boolean;
        axisBreakdown: AxisBreakdownItem[];
        itemFeedback: Record<string, PracticeItemFeedback>;
      };

  const executeTx = async (
    fn: (txQuery: typeof db.query, isRealTx: boolean) => Promise<TxResult>
  ): Promise<TxResult> => {
    const maybeTx = Object.prototype.hasOwnProperty.call(db, "withTransaction")
      ? (db as { withTransaction?: typeof db.withTransaction }).withTransaction
      : undefined;
    if (typeof maybeTx === "function") {
      return maybeTx((client) => fn(client.query.bind(client) as typeof db.query, true));
    }
    return fn(db.query, false);
  };

  const txOutcome = await executeTx(async (txQuery, isRealTx) => {
    if (isRealTx) {
      await txQuery(`SELECT id FROM enrollments WHERE id = $1 FOR UPDATE`, [enrollment.id]);
    }

    const attemptsRes = await txQuery<{ max_attempt?: string; count?: string }>(
      `SELECT COALESCE(MAX(attempt_no), 0)::text AS max_attempt, COUNT(*)::text AS count
       FROM assessment_submissions
       WHERE assessment_id = $1 AND student_id = $2`,
      [assessmentId, user.id]
    );
    const attemptNo =
      Number(attemptsRes.rows[0]?.max_attempt ?? attemptsRes.rows[0]?.count ?? "0") + 1;
    if (assessment.assessment_type === "graded" && attemptNo > assessment.max_attempts) {
      return { ok: false, errorStatus: 400, errorMessage: "Maximum attempts reached" };
    }

    const qRes = await txQuery<{
      id: string;
      question_type: string;
      options_json: unknown;
      correct_answer_json: unknown;
      explanation_es: string | null;
      explanation_en: string | null;
      points: string;
      thematic_axis_es?: string | null;
      thematic_axis_en?: string | null;
      distractor_autopsy_json?: unknown;
    }>(
      `SELECT id, question_type, options_json, correct_answer_json, explanation_es, explanation_en, points::text,
              thematic_axis_es, thematic_axis_en, distractor_autopsy_json
       FROM assessment_questions WHERE assessment_id = $1 ORDER BY sort_order ASC`,
      [assessmentId]
    );

    let totalPoints = 0;
    let earnedAuto = 0;
    let hasShortAnswer = false;
    const axisItems: Array<{ axisEs: string | null; axisEn: string | null; correct: boolean }> = [];
    const itemFeedback: Record<string, PracticeItemFeedback> = {};

    for (const q of qRes.rows) {
      const pts = Number(q.points);
      totalPoints += pts;
      const given = parsed.data.answers[q.id];

      if (q.question_type === "short_answer") {
        hasShortAnswer = true;
        continue;
      }

      const isCorrect = gradeQuestionAnswer(
        q.question_type,
        given,
        q.correct_answer_json,
        q.options_json
      );
      if (isCorrect) {
        earnedAuto += pts;
      }

      axisItems.push({
        axisEs: q.thematic_axis_es ?? null,
        axisEn: q.thematic_axis_en ?? null,
        correct: isCorrect,
      });

      let selectedIndex: number | null = null;
      if (given !== undefined && given !== null && q.question_type !== "multi_choice") {
        const norm = normalizeChoiceValue(given, q.options_json);
        if (/^\d+$/.test(norm)) {
          selectedIndex = Number(norm);
        }
      }

      const parsedAutopsy =
        q.distractor_autopsy_json !== undefined && q.distractor_autopsy_json !== null
          ? distractorAutopsyMapSchema.safeParse(q.distractor_autopsy_json)
          : null;
      const distractorAutopsy = parsedAutopsy?.success ? parsedAutopsy.data : undefined;
      const chosenTrap =
        !isCorrect && distractorAutopsy && selectedIndex !== null
          ? (distractorAutopsy[String(selectedIndex)] ?? null)
          : null;

      itemFeedback[q.id] = {
        correct: isCorrect,
        selectedIndex,
        explanationEs: q.explanation_es,
        explanationEn: q.explanation_en,
        chosenTrap,
        ...(distractorAutopsy ? { distractorAutopsy } : {}),
      };
    }

    const axisBreakdown = computeAxisBreakdown(axisItems);

    if (qRes.rows.length === 0 || totalPoints <= 0) {
      return { ok: false, errorStatus: 400, errorMessage: "Assessment has no gradable questions" };
    }

    const autoScorePct = Number(((earnedAuto / totalPoints) * 100).toFixed(2));
    const finalPct = hasShortAnswer ? null : autoScorePct;
    const passed = finalPct !== null ? finalPct >= Number(assessment.passing_score_pct) : null;

    const subRes = await txQuery<{ id: string }>(
      `INSERT INTO assessment_submissions (
         assessment_id, student_id, attempt_no, answers_json, auto_score, final_score_pct, passed
       ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [assessmentId, user.id, attemptNo, JSON.stringify(parsed.data.answers), earnedAuto, finalPct, passed]
    );

    if (assessment.assessment_type === "graded" && finalPct !== null) {
      await txQuery(
        `UPDATE enrollments
         SET final_grade_pct = COALESCE(
           (
             SELECT ROUND(AVG(per_ass.best_score), 2)
             FROM (
               SELECT MAX(s.final_score_pct) AS best_score
               FROM assessments a
               JOIN assessment_submissions s
                 ON s.assessment_id = a.id
                AND s.student_id = enrollments.student_id
               WHERE a.course_id = enrollments.course_id
                 AND a.is_published = true
                 AND a.assessment_type = 'graded'
                 AND s.final_score_pct IS NOT NULL
               GROUP BY a.id
             ) per_ass
           ),
           $2
         )
         WHERE id = $1`,
        [enrollment.id, finalPct]
      );
    }

    return {
      ok: true,
      submissionId: subRes.rows[0].id,
      attemptNo,
      earnedAuto,
      finalPct,
      passed,
      hasShortAnswer,
      axisBreakdown,
      itemFeedback,
    };
  });

  if (!txOutcome.ok) {
    return NextResponse.json({ error: txOutcome.errorMessage }, { status: txOutcome.errorStatus });
  }

  const {
    submissionId,
    attemptNo,
    earnedAuto,
    finalPct,
    passed,
    hasShortAnswer,
    axisBreakdown,
    itemFeedback,
  } = txOutcome;

  const summary = await recalculateEnrollmentAndMaybeIssueCertificate(enrollment.id);

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext: "learn",
    action: "assessment.submitted",
    resourceType: "assessment_submission",
    resourceId: submissionId,
    metadata: { assessmentType: assessment.assessment_type, attemptNo, autoScore: earnedAuto, finalPct, passed },
  });

  return NextResponse.json({
    ok: true,
    assessmentType: assessment.assessment_type,
    submissionId,
    attemptNo,
    finalScorePct: finalPct,
    passed,
    pendingManualReview: hasShortAnswer,
    axisBreakdown,
    itemFeedback: assessment.assessment_type === "practice" ? itemFeedback : undefined,
    certificate: summary?.certificate ?? null,
  });
}
