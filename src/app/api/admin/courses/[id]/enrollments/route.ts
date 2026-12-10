import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";

const uuidSchema = z.string().uuid();

const enrollSchema = z.object({
  studentId: z.string().uuid(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const { id: courseId } = await context.params;
  if (!uuidSchema.safeParse(courseId).success) {
    return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
  }

  const courseRes = await query(`SELECT 1 FROM courses WHERE id = $1 LIMIT 1`, [courseId]);
  if (!courseRes.rowCount) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  const res = await query(
    `SELECT e.id, e.student_id, e.status, e.progress_pct::text, e.final_grade_pct::text,
            e.enrolled_at, e.completed_at, u.full_name, u.email
     FROM enrollments e
     JOIN users u ON u.id = e.student_id
     WHERE e.course_id = $1
     ORDER BY e.enrolled_at DESC`,
    [courseId]
  );

  return NextResponse.json({ ok: true, enrollments: res.rows });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const { id: courseId } = await context.params;
  if (!uuidSchema.safeParse(courseId).success) {
    return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = enrollSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid studentId" }, { status: 400 });
  }

  const courseRes = await query(`SELECT 1 FROM courses WHERE id = $1 LIMIT 1`, [courseId]);
  if (!courseRes.rowCount) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  const userRes = await query<{ role: string; status: string }>(
    `SELECT role, status FROM users WHERE id = $1 LIMIT 1`,
    [parsed.data.studentId]
  );
  const student = userRes.rows[0];
  if (!student || student.status !== "active") {
    return NextResponse.json(
      { error: "Target user not found or not active" },
      { status: 400 }
    );
  }

  const enrRes = await query<{ id: string }>(
    `INSERT INTO enrollments (student_id, course_id, status)
     VALUES ($1, $2, 'active')
     ON CONFLICT (student_id, course_id)
     DO UPDATE SET status = CASE WHEN enrollments.status = 'dropped' THEN 'active' ELSE enrollments.status END
     RETURNING id`,
    [parsed.data.studentId, courseId]
  );

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "enrollment.created",
    resourceType: "enrollment",
    resourceId: enrRes.rows[0].id,
    afterState: { courseId, studentId: parsed.data.studentId },
  });

  return NextResponse.json(
    { ok: true, enrollmentId: enrRes.rows[0].id },
    { status: 201 }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;
  const admin = auth.user;

  const { id: courseId } = await context.params;
  if (!uuidSchema.safeParse(courseId).success) {
    return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
  }

  let studentId = req.nextUrl.searchParams.get("studentId");
  if (!studentId) {
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && typeof (body as { studentId?: unknown }).studentId === "string") {
      studentId = (body as { studentId: string }).studentId;
    }
  }

  if (!studentId || !uuidSchema.safeParse(studentId).success) {
    return NextResponse.json({ error: "Valid studentId is required" }, { status: 400 });
  }

  const upd = await query<{ id: string }>(
    `UPDATE enrollments
     SET status = 'dropped'
     WHERE course_id = $1 AND student_id = $2
     RETURNING id`,
    [courseId, studentId]
  );

  if (!upd.rowCount) {
    return NextResponse.json({ error: "Enrollment not found" }, { status: 404 });
  }

  await logAudit({
    actorId: admin.id,
    actorRole: admin.role,
    portalContext: "admin",
    action: "enrollment.dropped",
    resourceType: "enrollment",
    resourceId: upd.rows[0].id,
    afterState: { courseId, studentId, status: "dropped" },
  });

  return NextResponse.json({ ok: true });
}
