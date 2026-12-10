import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { lessonBelongsToCourse } from "@/lib/permissions";
import { query } from "@/lib/db";
import { interpolatedQuestionSchema } from "@/lib/nous";

const videoDilemmaSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid(),
  selectedIndex: z.number().int().min(0).max(3),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = videoDilemmaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid video dilemma payload" }, { status: 400 });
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

  const lessonRes = await query<{ interpolated_question_json: unknown }>(
    `SELECT interpolated_question_json
     FROM lessons
     WHERE id = $1
     LIMIT 1`,
    [parsed.data.lessonId]
  );
  const rawQuestion = lessonRes.rows[0]?.interpolated_question_json;
  if (!rawQuestion) {
    return NextResponse.json({ error: "Interpolated question not found" }, { status: 404 });
  }

  const parsedQuestion = interpolatedQuestionSchema.safeParse(rawQuestion);
  if (!parsedQuestion.success) {
    return NextResponse.json({ error: "Interpolated question is invalid" }, { status: 404 });
  }

  const correct = parsed.data.selectedIndex === parsedQuestion.data.correctIndex;

  await query(
    `INSERT INTO lesson_progress (
       enrollment_id, lesson_id, interpolated_answered, interpolated_answer_index
     )
     VALUES ($1, $2, true, $3)
     ON CONFLICT (enrollment_id, lesson_id)
     DO UPDATE SET
       interpolated_answered = true,
       interpolated_answer_index = EXCLUDED.interpolated_answer_index`,
    [enr.id, parsed.data.lessonId, parsed.data.selectedIndex]
  );

  return NextResponse.json({
    ok: true,
    correct,
    selectedIndex: parsed.data.selectedIndex,
    explanationEs: parsedQuestion.data.explanationEs,
    explanationEn: parsedQuestion.data.explanationEn,
    unlocked: true,
  });
}
