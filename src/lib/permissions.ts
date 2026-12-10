import { query } from "./db";
import type { SessionUser } from "./auth";

export async function canManageCourse(user: SessionUser, courseId: string): Promise<boolean> {
  if (user.role === "superadmin") return true;
  if (user.role !== "teacher") return false;
  const res = await query(
    `SELECT 1 FROM course_teachers WHERE course_id = $1 AND teacher_id = $2 LIMIT 1`,
    [courseId, user.id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function canAccessCourseAsStudent(
  user: SessionUser,
  courseId: string
): Promise<boolean> {
  if (user.role === "superadmin") return true;
  if (user.role === "teacher") {
    return canManageCourse(user, courseId);
  }
  const res = await query(
    `SELECT 1
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE e.course_id = $1
       AND e.student_id = $2
       AND e.status <> 'dropped'
       AND c.status IN ('published', 'archived')
     LIMIT 1`,
    [courseId, user.id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function moduleBelongsToCourse(
  moduleId: string,
  courseId: string
): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM modules WHERE id = $1 AND course_id = $2 LIMIT 1`,
    [moduleId, courseId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function lessonBelongsToCourse(
  lessonId: string,
  courseId: string
): Promise<boolean> {
  const res = await query(
    `SELECT 1
     FROM lessons l
     JOIN modules m ON m.id = l.module_id
     WHERE l.id = $1 AND m.course_id = $2
     LIMIT 1`,
    [lessonId, courseId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function getCourseIdForLesson(lessonId: string): Promise<string | null> {
  const res = await query<{ course_id: string }>(
    `SELECT m.course_id
     FROM lessons l
     JOIN modules m ON m.id = l.module_id
     WHERE l.id = $1
     LIMIT 1`,
    [lessonId]
  );
  return res.rows[0]?.course_id ?? null;
}
