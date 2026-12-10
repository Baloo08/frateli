import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockQuery,
  mockWithTransaction,
  mockPoolConnect,
  mockClientQuery,
  mockClientRelease,
  mockRequireApiAuth,
  mockRequireApiRole,
  mockRequireApiStudioAccess,
  mockGetCurrentUser,
  mockCreateSession,
  mockDestroySession,
  mockGetAuth0Session,
  mockIsAuth0Configured,
  mockCanManageCourse,
  mockLessonBelongsToCourse,
  mockGetCourseIdForLesson,
  mockRecalculate,
  mockPutObject,
  mockDownloadGoogleDriveFile,
  mockLogAudit,
  mockEnqueueEmail,
  mockCheckRateLimit,
  mockInvalidateUserRbacCache,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockWithTransaction: vi.fn(),
  mockPoolConnect: vi.fn(),
  mockClientQuery: vi.fn(),
  mockClientRelease: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockRequireApiRole: vi.fn(),
  mockRequireApiStudioAccess: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockCreateSession: vi.fn(async () => "sess-tok"),
  mockDestroySession: vi.fn(async () => undefined),
  mockGetAuth0Session: vi.fn(async () => null),
  mockIsAuth0Configured: vi.fn(() => false),
  mockCanManageCourse: vi.fn(),
  mockLessonBelongsToCourse: vi.fn(),
  mockGetCourseIdForLesson: vi.fn(),
  mockRecalculate: vi.fn(async () => ({
    progressPct: 100,
    finalGradePct: 100,
    completedCourse: false,
    certificate: null,
  })),
  mockPutObject: vi.fn(async (key: string, body: Buffer) => ({
    key,
    driver: "local" as const,
    sizeBytes: body.byteLength,
  })),
  mockDownloadGoogleDriveFile: vi.fn(),
  mockLogAudit: vi.fn(async () => undefined),
  mockEnqueueEmail: vi.fn(async () => "outbox-1"),
  mockCheckRateLimit: vi.fn(async () => true),
  mockInvalidateUserRbacCache: vi.fn(async () => undefined),
}));

vi.mock("../db", () => ({
  query: mockQuery,
  withTransaction: mockWithTransaction,
  getPool: () => ({
    connect: mockPoolConnect,
  }),
}));

vi.mock("../auth", async () => {
  const actual = await vi.importActual<typeof import("../auth")>("../auth");
  return {
    ...actual,
    requireApiAuth: mockRequireApiAuth,
    requireApiRole: mockRequireApiRole,
    requireApiStudioAccess: mockRequireApiStudioAccess,
    getCurrentUser: mockGetCurrentUser,
    createSession: mockCreateSession,
    destroySession: mockDestroySession,
  };
});

vi.mock("../auth0", () => ({
  getAuth0Session: mockGetAuth0Session,
  isAuth0Configured: mockIsAuth0Configured,
}));

vi.mock("../permissions", () => ({
  canManageCourse: mockCanManageCourse,
  lessonBelongsToCourse: mockLessonBelongsToCourse,
  moduleBelongsToCourse: vi.fn(async () => true),
  getCourseIdForLesson: mockGetCourseIdForLesson,
}));

vi.mock("../progress", async () => {
  const actual = await vi.importActual<typeof import("../progress")>("../progress");
  return {
    ...actual,
    recalculateEnrollmentAndMaybeIssueCertificate: mockRecalculate,
  };
});

vi.mock("../storage", () => ({
  putObject: mockPutObject,
  getActiveStorageDriver: vi.fn(() => "local"),
  getPresignedPutUrl: vi.fn(async () => null),
}));

vi.mock("../google", () => ({
  downloadGoogleDriveFile: mockDownloadGoogleDriveFile,
  createGoogleCalendarSession: vi.fn(),
  createGoogleDoc: vi.fn(),
  createGoogleSheet: vi.fn(),
  createGoogleSlides: vi.fn(),
  getActiveGoogleIntegration: vi.fn(),
  listGoogleDriveFiles: vi.fn(),
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../email", () => ({
  enqueueEmail: mockEnqueueEmail,
}));

vi.mock("../redis", () => ({
  checkRateLimit: mockCheckRateLimit,
  invalidateUserRbacCache: mockInvalidateUserRbacCache,
}));

vi.mock("../queues", () => ({
  getVideoQueue: () => ({ add: vi.fn(async () => ({ id: "vjob-1" })) }),
}));

import { hashPassword } from "../crypto";
import { bootstrapSuperadminIfNeeded, runMigrations } from "../../db/migrate-lib";
import { resetEnvCache } from "../env";
import { POST as teachUploadPost } from "../../app/api/teach/courses/[id]/upload/route";
import { POST as studioInitPost } from "../../app/api/studio/projects/[projectId]/uploads/init/route";
import { POST as studioCompletePost } from "../../app/api/studio/projects/[projectId]/uploads/complete/route";
import { POST as drivePost } from "../../app/api/integrations/google/drive/route";
import { POST as submitPost } from "../../app/api/learn/assessments/[id]/submit/route";
import { POST as progressPost } from "../../app/api/learn/progress/route";
import { POST as curriculumPost } from "../../app/api/teach/courses/[id]/curriculum/route";
import { POST as teachAssessmentsPost } from "../../app/api/teach/courses/[id]/assessments/route";
import { POST as adminCoursesPost, PATCH as adminCoursesPatch } from "../../app/api/admin/courses/route";
import { POST as adminEnrollPost, DELETE as adminEnrollDelete } from "../../app/api/admin/courses/[id]/enrollments/route";
import { POST as authLoginPost } from "../../app/api/auth/login/route";
import { POST as authLogoutPost } from "../../app/api/auth/logout/route";
import { POST as authRegisterPost } from "../../app/api/auth/register/route";
import { POST as authAcceptInvitePost } from "../../app/api/auth/accept-invite/route";

const ADMIN_ID = "00000000-0000-4000-8000-000000000001";
const TEACHER_ID = "00000000-0000-4000-8000-000000000002";
const STUDENT_ID = "00000000-0000-4000-8000-000000000003";
const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const LESSON_ID = "22222222-2222-4222-8222-222222222222";
const FOREIGN_LESSON_ID = "33333333-3333-4333-8333-333333333333";
const PROJECT_ID = "44444444-4444-4444-8444-444444444444";
const ASSET_ID = "55555555-5555-4555-8555-555555555555";
const ASSESSMENT_ID = "66666666-6666-4666-8666-666666666666";
const ENROLLMENT_ID = "77777777-7777-4777-8777-777777777777";
const SUBMISSION_ID = "88888888-8888-4888-8888-888888888888";

const zeroQuotaTeacher = {
  id: TEACHER_ID,
  email: "zero@frateli.edu",
  fullName: "Zero Quota Teacher",
  role: "teacher" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: true,
  storageQuotaBytes: 0,
};

const activeAdmin = {
  id: ADMIN_ID,
  email: "admin@frateli.edu",
  fullName: "Admin",
  role: "superadmin" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: true,
  storageQuotaBytes: 10_000_000,
};

const activeStudent = {
  id: STUDENT_ID,
  email: "student@frateli.edu",
  fullName: "Student",
  role: "student" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: false,
  storageQuotaBytes: 0,
};

describe("Tier 5: Course lifecycle adversarial protections, quota=0, concurrency, migrate-lib & admin/auth routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWithTransaction.mockImplementation(
      async (fn: (c: { query: typeof mockQuery }) => Promise<unknown>) => fn({ query: mockQuery })
    );
  });

  it("enforces storage_quota_bytes = 0 (and fileSizeBytes overflow) across teach upload, studio init/complete, and Drive import", async () => {
    // 1. POST /api/teach/courses/[id]/upload -> 403
    mockRequireApiAuth.mockResolvedValueOnce({ user: zeroQuotaTeacher });
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockLessonBelongsToCourse.mockResolvedValueOnce(true);
    mockQuery.mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 });

    const teachForm = new FormData();
    teachForm.set("file", new File([Buffer.alloc(1024)], "doc.pdf", { type: "application/pdf" }));
    teachForm.set("lessonId", LESSON_ID);

    const teachRes = await teachUploadPost(
      new NextRequest(`http://localhost/api/teach/courses/${COURSE_ID}/upload`, {
        method: "POST",
        body: teachForm,
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(teachRes.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();

    // 2. POST /api/studio/projects/[id]/uploads/init with quota=0 -> 403
    mockRequireApiStudioAccess.mockResolvedValueOnce({ user: zeroQuotaTeacher });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ owner_id: TEACHER_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 });
    const initZeroRes = await studioInitPost(
      new NextRequest(`http://localhost/api/studio/projects/${PROJECT_ID}/uploads/init`, {
        method: "POST",
        body: JSON.stringify({ fileName: "rec.webm", fileSizeBytes: 512 }),
      }),
      { params: Promise.resolve({ projectId: PROJECT_ID }) }
    );
    expect(initZeroRes.status).toBe(403);

    // 2b. POST /api/studio/projects/[id]/uploads/init with fileSizeBytes exceeding quota -> 403
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...zeroQuotaTeacher, storageQuotaBytes: 1000 },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ owner_id: TEACHER_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ used_bytes: "600" }], rowCount: 1 });
    const initOverflowRes = await studioInitPost(
      new NextRequest(`http://localhost/api/studio/projects/${PROJECT_ID}/uploads/init`, {
        method: "POST",
        body: JSON.stringify({ fileName: "rec.webm", fileSizeBytes: 500 }),
      }),
      { params: Promise.resolve({ projectId: PROJECT_ID }) }
    );
    expect(initOverflowRes.status).toBe(403);

    // 3. POST /api/studio/projects/[id]/uploads/complete multipart with quota=0 -> 403
    mockRequireApiStudioAccess.mockResolvedValueOnce({ user: zeroQuotaTeacher });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ owner_id: TEACHER_ID, latest_asset_id: ASSET_ID, lesson_id: null, content_locale: "es" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ASSET_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 });
    const compForm = new FormData();
    compForm.set("file", new File([Buffer.alloc(512)], "rec.webm", { type: "video/webm" }));
    compForm.set("assetId", ASSET_ID);
    const compRes = await studioCompletePost(
      new NextRequest(`http://localhost/api/studio/projects/${PROJECT_ID}/uploads/complete`, {
        method: "POST",
        body: compForm,
      }),
      { params: Promise.resolve({ projectId: PROJECT_ID }) }
    );
    expect(compRes.status).toBe(403);

    // 4. POST /api/integrations/google/drive import_file with quota=0 -> 403
    mockRequireApiRole.mockResolvedValueOnce({ user: zeroQuotaTeacher });
    mockGetCourseIdForLesson.mockResolvedValueOnce(COURSE_ID);
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockDownloadGoogleDriveFile.mockResolvedValueOnce({
      buffer: Buffer.from("pdf-bytes"),
      fileName: "handout.pdf",
      mimeType: "application/pdf",
      webViewLink: "https://drive.google.com/file/d/1",
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 });

    const driveRes = await drivePost(
      new NextRequest("http://localhost/api/integrations/google/drive", {
        method: "POST",
        body: JSON.stringify({ action: "import_file", lessonId: LESSON_ID, fileId: "drv-1" }),
      })
    );
    expect(driveRes.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("rejects 0-question graded submissions (400), locks enrollment FOR UPDATE, uses MAX(attempt_no)+1 & aggregates multi-assessment grades", async () => {
    // 1. 0-question graded assessment -> 400 (never 100% auto-pass)
    mockRequireApiAuth.mockResolvedValueOnce({ user: activeStudent });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ASSESSMENT_ID,
            course_id: COURSE_ID,
            assessment_type: "graded",
            passing_score_pct: "70",
            max_attempts: 3,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ max_attempt: "0", count: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // 0 questions

    const zeroQRes = await submitPost(
      new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: {} }),
      }),
      { params: Promise.resolve({ id: ASSESSMENT_ID }) }
    );
    expect(zeroQRes.status).toBe(400);

    // 2. Concurrent-safe transaction locks enrollment FOR UPDATE, uses MAX(attempt_no)+1, and updates final_grade_pct via AVG(MAX)
    mockRequireApiAuth.mockResolvedValueOnce({ user: activeStudent });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ASSESSMENT_ID,
            course_id: COURSE_ID,
            assessment_type: "graded",
            passing_score_pct: "70",
            max_attempts: 3,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // SELECT ... FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ max_attempt: "1", count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "q1",
            question_type: "true_false",
            options_json: { es: ["V", "F"], en: ["T", "F"] },
            correct_answer_json: "T",
            explanation_es: null,
            explanation_en: null,
            points: "10",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: SUBMISSION_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const okRes = await submitPost(
      new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: { q1: "T" } }),
      }),
      { params: Promise.resolve({ id: ASSESSMENT_ID }) }
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { attemptNo: number };
    expect(okJson.attemptNo).toBe(2);

    const allSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n");
    expect(allSql).toContain("FOR UPDATE");
    expect(allSql).toContain("ROUND(AVG(per_ass.best_score), 2)");
    expect(allSql).not.toContain("GREATEST(COALESCE(final_grade_pct");

    // 3. Teach grade_submission also uses multi-assessment AVG(MAX) aggregation
    mockRequireApiAuth.mockResolvedValueOnce({
      user: { ...zeroQuotaTeacher, storageQuotaBytes: 1000 },
    });
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            student_id: STUDENT_ID,
            email: "student@frateli.edu",
            full_name: "Student",
            preferred_locale: "es",
            assessment_type: "graded",
            assessment_title_es: "Final",
            assessment_title_en: "Final",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 });

    const gradeRes = await teachAssessmentsPost(
      new NextRequest(`http://localhost/api/teach/courses/${COURSE_ID}/assessments`, {
        method: "POST",
        body: JSON.stringify({
          action: "grade_submission",
          submissionId: SUBMISSION_ID,
          manualScore: 40,
          finalScorePct: 40,
          passed: false,
        }),
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(gradeRes.status).toBe(200);
    const gradeSql = String(mockQuery.mock.calls.at(-1)?.[0]);
    expect(gradeSql).toContain("ROUND(AVG(per_ass.best_score), 2)");

    // 4. progress.ts (real implementation) blocks completion when another published graded assessment lacks a scored submission
    const actualProgress = await vi.importActual<typeof import("../progress")>("../progress");
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: "100.00",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "2", completed: "2" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "2", missing_count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const progSummary = await actualProgress.recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);
    expect(progSummary?.completedCourse).toBe(false);
  });

  it("returns 403 for cross-course move_lesson/delete_lesson without writing audit_logs and blocks draft course progress/submit", async () => {
    // 1. Cross-course move_lesson & delete_lesson -> 403, zero logAudit
    mockRequireApiAuth.mockResolvedValue({ user: zeroQuotaTeacher });
    mockCanManageCourse.mockResolvedValue(true);
    mockLessonBelongsToCourse.mockResolvedValue(false);

    const moveRes = await curriculumPost(
      new NextRequest(`http://localhost/api/teach/courses/${COURSE_ID}/curriculum`, {
        method: "POST",
        body: JSON.stringify({
          action: "move_lesson",
          lessonId: FOREIGN_LESSON_ID,
          direction: "up",
        }),
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(moveRes.status).toBe(403);

    const delRes = await curriculumPost(
      new NextRequest(`http://localhost/api/teach/courses/${COURSE_ID}/curriculum`, {
        method: "POST",
        body: JSON.stringify({
          action: "delete_lesson",
          lessonId: FOREIGN_LESSON_ID,
        }),
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(delRes.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();

    // 2. Draft course enforcement in /api/learn/progress and /api/learn/assessments/[id]/submit
    mockRequireApiAuth.mockResolvedValueOnce({ user: activeStudent });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const draftProgRes = await progressPost(
      new NextRequest("http://localhost/api/learn/progress", {
        method: "POST",
        body: JSON.stringify({ courseId: COURSE_ID, lessonId: LESSON_ID, isCompleted: true }),
      })
    );
    expect(draftProgRes.status).toBe(403);
    expect(String(mockQuery.mock.calls[0]?.[0])).toContain("c.status IN ('published', 'archived')");

    mockRequireApiAuth.mockResolvedValueOnce({ user: activeStudent });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ASSESSMENT_ID,
            course_id: COURSE_ID,
            assessment_type: "graded",
            passing_score_pct: "70",
            max_attempts: 3,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const draftSubRes = await submitPost(
      new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: {} }),
      }),
      { params: Promise.resolve({ id: ASSESSMENT_ID }) }
    );
    expect(draftSubRes.status).toBe(403);
    expect(String(mockQuery.mock.calls[2]?.[0])).toContain("c.status IN ('published', 'archived')");
  });

  it("migrate-lib runMigrations acquires advisory lock, runs bootstrapSuperadminIfNeeded before 004_, and rolls back on SQL failure", async () => {
    const prevEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
    const prevPass = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    process.env.BOOTSTRAP_ADMIN_EMAIL = "  Admin@Frateli.Edu ";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "StrongPassword123!";
    resetEnvCache();

    // 1. Direct bootstrapSuperadminIfNeeded normalizes email to lowercase and skips when superadmin exists
    const directQueries: Array<{ sql: string; params?: unknown[] }> = [];
    const fakeClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        directQueries.push({ sql, params });
        if (sql.includes("to_regclass")) return { rows: [{ exists: true }], rowCount: 1 };
        if (sql.includes("count(*)::text")) return { rows: [{ count: "0" }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      }),
    };
    const { getEnv } = await import("../env");
    await bootstrapSuperadminIfNeeded(fakeClient as never, getEnv());
    const insertAdmin = directQueries.find((q) => q.sql.includes("INSERT INTO users"));
    expect(insertAdmin?.params?.[0]).toBe("admin@frateli.edu");

    // Skip insert when superadmin already exists
    const skipQueries: string[] = [];
    await bootstrapSuperadminIfNeeded(
      {
        query: vi.fn(async (sql: string) => {
          skipQueries.push(sql);
          if (sql.includes("to_regclass")) return { rows: [{ exists: true }], rowCount: 1 };
          if (sql.includes("count(*)::text")) return { rows: [{ count: "1" }], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        }),
      } as never,
      getEnv()
    );
    expect(skipQueries.some((s) => s.includes("INSERT INTO users"))).toBe(false);

    // 2. Full runMigrations() advisory lock + BEGIN/ROLLBACK on failure + unlock
    const migrationSqlLog: string[] = [];
    mockPoolConnect.mockResolvedValueOnce({
      query: mockClientQuery.mockImplementation(async (sql: string) => {
        migrationSqlLog.push(sql);
        if (sql.includes("SELECT 1 FROM schema_migrations")) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("to_regclass")) return { rows: [{ exists: false }], rowCount: 1 };
        if (sql.includes("CREATE TABLE IF NOT EXISTS users")) {
          throw new Error("Simulated SQL failure in 001_init.sql");
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mockClientRelease,
    });

    await expect(runMigrations()).rejects.toThrow("Simulated SQL failure in 001_init.sql");
    expect(migrationSqlLog[0]).toContain("pg_advisory_lock");
    expect(migrationSqlLog).toContain("BEGIN");
    expect(migrationSqlLog).toContain("ROLLBACK");
    expect(migrationSqlLog.at(-1)).toContain("pg_advisory_unlock");
    expect(mockClientRelease).toHaveBeenCalledTimes(1);

    if (prevEmail === undefined) delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    else process.env.BOOTSTRAP_ADMIN_EMAIL = prevEmail;
    if (prevPass === undefined) delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
    else process.env.BOOTSTRAP_ADMIN_PASSWORD = prevPass;
    resetEnvCache();
  });

  it("admin/courses and admin/courses/[id]/enrollments enforce instructor eligibility, rejection reason >=5, and enrollment rules", async () => {
    // 1. POST /api/admin/courses with ineligible instructor -> 400
    mockRequireApiRole.mockResolvedValueOnce({ user: activeAdmin });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const badInstrRes = await adminCoursesPost(
      new NextRequest("http://localhost/api/admin/courses", {
        method: "POST",
        body: JSON.stringify({
          slug: "valid-slug",
          titleEs: "Curso Demo",
          titleEn: "Demo Course",
          descriptionEs: "Descripción válida",
          descriptionEn: "Valid description",
          teacherId: STUDENT_ID,
        }),
      })
    );
    expect(badInstrRes.status).toBe(400);

    // 2. PATCH /api/admin/courses pending_review -> draft without >= 5 char reason -> 400
    mockRequireApiRole.mockResolvedValueOnce({ user: activeAdmin });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: COURSE_ID, status: "pending_review", title_es: "C", title_en: "C" }],
      rowCount: 1,
    });
    const shortRejectRes = await adminCoursesPatch(
      new NextRequest("http://localhost/api/admin/courses", {
        method: "PATCH",
        body: JSON.stringify({ courseId: COURSE_ID, status: "draft", reason: "no" }),
      })
    );
    expect(shortRejectRes.status).toBe(400);

    // 3. POST & DELETE /api/admin/courses/[id]/enrollments
    mockRequireApiRole.mockResolvedValueOnce({ user: activeAdmin });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ role: "student", status: "suspended" }], rowCount: 1 });
    const suspEnroll = await adminEnrollPost(
      new NextRequest(`http://localhost/api/admin/courses/${COURSE_ID}/enrollments`, {
        method: "POST",
        body: JSON.stringify({ studentId: STUDENT_ID }),
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(suspEnroll.status).toBe(400);

    mockRequireApiRole.mockResolvedValueOnce({ user: activeAdmin });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 });
    const dropRes = await adminEnrollDelete(
      new NextRequest(
        `http://localhost/api/admin/courses/${COURSE_ID}/enrollments?studentId=${STUDENT_ID}`,
        { method: "DELETE" }
      ),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );
    expect(dropRes.status).toBe(200);
  });

  it("auth/{login,logout,register,accept-invite} handle credential failure, logout redirect, duplicate 409 & expired invites", async () => {
    // 1. /api/auth/login invalid password -> 401
    const hash = await hashPassword("CorrectPass123!");
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: STUDENT_ID,
          password_hash: hash,
          role: "student",
          status: "active",
          video_editor_enabled: false,
        },
      ],
      rowCount: 1,
    });
    const badLogin = await authLoginPost(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "student@frateli.edu", password: "WrongPassword" }),
      })
    );
    expect(badLogin.status).toBe(401);

    // 2. /api/auth/logout -> /auth/logout when Auth0 session exists, /login otherwise
    mockGetCurrentUser.mockResolvedValue(activeStudent);
    mockIsAuth0Configured.mockReturnValue(true);
    mockGetAuth0Session.mockResolvedValueOnce({ user: { email: "student@frateli.edu" } } as never);
    const logoutAuth0 = await authLogoutPost();
    expect(await logoutAuth0.json()).toEqual({ ok: true, redirectTo: "/auth/logout" });

    mockIsAuth0Configured.mockReturnValue(false);
    const logoutLocal = await authLogoutPost();
    expect(await logoutLocal.json()).toEqual({ ok: true, redirectTo: "/login" });

    // 3. /api/auth/register duplicate email -> 409
    mockQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }], rowCount: 1 });
    const dupReg = await authRegisterPost(
      new NextRequest("http://localhost/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          fullName: "Student Demo",
          email: "student@frateli.edu",
          password: "ValidPassword123!",
        }),
      })
    );
    expect(dupReg.status).toBe(409);

    // 4. /api/auth/accept-invite expired token -> 400; valid token -> 200
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: TEACHER_ID, role: "teacher", invite_expires_at: new Date(Date.now() - 10_000) }],
      rowCount: 1,
    });
    const expInvite = await authAcceptInvitePost(
      new NextRequest("http://localhost/api/auth/accept-invite", {
        method: "POST",
        body: JSON.stringify({ token: "a".repeat(24), password: "NewPassword123!" }),
      })
    );
    expect(expInvite.status).toBe(400);

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: TEACHER_ID, role: "teacher", invite_expires_at: new Date(Date.now() + 60_000) }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const okInvite = await authAcceptInvitePost(
      new NextRequest("http://localhost/api/auth/accept-invite", {
        method: "POST",
        body: JSON.stringify({ token: "a".repeat(24), password: "NewPassword123!" }),
      })
    );
    expect(okInvite.status).toBe(200);
    expect(await okInvite.json()).toEqual({ ok: true, redirectTo: "/teach" });
    expect(mockInvalidateUserRbacCache).toHaveBeenCalledWith(TEACHER_ID);
  });
});
