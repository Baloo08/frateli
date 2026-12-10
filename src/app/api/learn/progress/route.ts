import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { lessonBelongsToCourse } from "@/lib/permissions";
import { query } from "@/lib/db";
import { recalculateEnrollmentAndMaybeIssueCertificate } from "@/lib/progress";
import { countWords, praxisWorkshopSchema } from "@/lib/nous";

const progressSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid(),
  watchedSec: z.coerce.number().int().min(0).default(0),
  lastPositionSec: z.coerce.number().int().min(0).default(0),
  isCompleted: z.boolean().default(false),
  nousReflection: z.string().max(5000).optional(),
  praxisEssayText: z.string().max(20000).optional(),
  praxisOralChecked: z.boolean().optional(),
  praxisSubmit: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = progressSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid progress payload" }, { status: 400 });
  }

  const enrRes = await query<{ id: string }>(
    `SELECT e.id
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = $1
       AND e.course_id = $2
       AND e.status <> 'dropped'
       AND c.status IN ('published', 'archived')
     LIMIT 1`,
    [user.id, parsed.data.courseId]
  );
  const enr = enrRes.rows[0];
  if (!enr) {
    return NextResponse.json({ error: "Not enrolled in an active published course" }, { status: 403 });
  }

  if (!(await lessonBelongsToCourse(parsed.data.lessonId, parsed.data.courseId))) {
    return NextResponse.json({ error: "Lesson does not belong to this course" }, { status: 403 });
  }

  if (parsed.data.praxisSubmit === true && countWords(parsed.data.praxisEssayText ?? "") < 200) {
    return NextResponse.json(
      { error: "La composición requiere al menos 200 palabras.", code: "praxis_min_words" },
      { status: 400 }
    );
  }

  if (parsed.data.isCompleted === true) {
    const lockRes = await query<{
      interpolated_question_json: unknown;
      praxis_workshop_json: unknown;
      interpolated_answered: boolean | null;
      praxis_essay_text: string | null;
    }>(
      `SELECT l.interpolated_question_json,
              l.praxis_workshop_json,
              lp.interpolated_answered,
              lp.praxis_essay_text
       FROM lessons l
       LEFT JOIN lesson_progress lp
         ON lp.lesson_id = l.id AND lp.enrollment_id = $1
       WHERE l.id = $2
       LIMIT 1`,
      [enr.id, parsed.data.lessonId]
    );

    const lockRow = lockRes.rows[0];
    if (lockRow?.interpolated_question_json != null && !lockRow.interpolated_answered) {
      return NextResponse.json(
        {
          error: "Responde el mini-dilema de la micro-cápsula antes de completar la lección.",
          code: "dilemma_required",
        },
        { status: 400 }
      );
    }

    if (lockRow?.praxis_workshop_json != null) {
      const praxisConfig = praxisWorkshopSchema.safeParse(lockRow.praxis_workshop_json);
      const minWords = praxisConfig.success ? praxisConfig.data.minWords : 200;
      const effectiveEssay = parsed.data.praxisEssayText ?? lockRow.praxis_essay_text ?? "";
      if (countWords(effectiveEssay) < minWords) {
        return NextResponse.json(
          {
            error: "La composición del taller requiere al menos 200 palabras.",
            code: "praxis_min_words",
          },
          { status: 400 }
        );
      }
    }
  }

  await query(
    `INSERT INTO lesson_progress (
       enrollment_id, lesson_id, watched_sec, last_position_sec, is_completed, completed_at,
       nous_reflection, praxis_essay_text, praxis_oral_checked
     )
     VALUES (
       $1, $2, $3, $4, $5, CASE WHEN $5 THEN now() ELSE NULL END,
       $6, $7, COALESCE($8::boolean, false)
     )
     ON CONFLICT (enrollment_id, lesson_id)
     DO UPDATE SET
       watched_sec = GREATEST(lesson_progress.watched_sec, EXCLUDED.watched_sec),
       last_position_sec = EXCLUDED.last_position_sec,
       is_completed = lesson_progress.is_completed OR EXCLUDED.is_completed,
       completed_at = COALESCE(lesson_progress.completed_at, CASE WHEN EXCLUDED.is_completed THEN now() ELSE NULL END),
       nous_reflection = COALESCE(EXCLUDED.nous_reflection, lesson_progress.nous_reflection),
       praxis_essay_text = COALESCE(EXCLUDED.praxis_essay_text, lesson_progress.praxis_essay_text),
       praxis_oral_checked = CASE
         WHEN $8::boolean IS NULL THEN lesson_progress.praxis_oral_checked
         ELSE $8::boolean
       END`,
    [
      enr.id,
      parsed.data.lessonId,
      parsed.data.watchedSec,
      parsed.data.lastPositionSec,
      parsed.data.isCompleted,
      parsed.data.nousReflection ?? null,
      parsed.data.praxisEssayText ?? null,
      parsed.data.praxisOralChecked ?? null,
    ]
  );

  const summary = await recalculateEnrollmentAndMaybeIssueCertificate(enr.id);
  return NextResponse.json({ ok: true, ...summary });
}
