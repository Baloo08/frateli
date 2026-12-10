import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { lessonBelongsToCourse } from "@/lib/permissions";
import { query } from "@/lib/db";
import { recalculateEnrollmentAndMaybeIssueCertificate } from "@/lib/progress";

const progressSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid(),
  watchedSec: z.coerce.number().int().min(0).default(0),
  lastPositionSec: z.coerce.number().int().min(0).default(0),
  isCompleted: z.boolean().default(false),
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

  await query(
    `INSERT INTO lesson_progress (enrollment_id, lesson_id, watched_sec, last_position_sec, is_completed, completed_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN now() ELSE NULL END)
     ON CONFLICT (enrollment_id, lesson_id)
     DO UPDATE SET
       watched_sec = GREATEST(lesson_progress.watched_sec, EXCLUDED.watched_sec),
       last_position_sec = EXCLUDED.last_position_sec,
       is_completed = lesson_progress.is_completed OR EXCLUDED.is_completed,
       completed_at = COALESCE(lesson_progress.completed_at, CASE WHEN EXCLUDED.is_completed THEN now() ELSE NULL END)`,
    [
      enr.id,
      parsed.data.lessonId,
      parsed.data.watchedSec,
      parsed.data.lastPositionSec,
      parsed.data.isCompleted,
    ]
  );

  const summary = await recalculateEnrollmentAndMaybeIssueCertificate(enr.id);
  return NextResponse.json({ ok: true, ...summary });
}
