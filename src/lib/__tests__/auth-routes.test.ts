import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const {
  mockQuery,
  mockWithTransaction,
  mockGetCurrentUserResolution,
  mockRequireApiAuth,
  mockRequireApiRole,
  mockRequireApiStudioAccess,
  mockCanManageCourse,
  mockCanAccessCourseAsStudent,
  mockLessonBelongsToCourse,
  mockGetCourseIdForLesson,
  mockIsAiConfigured,
  mockRevokeAllUserSessionCaches,
  mockInvalidateUserRbacCache,
  mockRecordDeniedAuthAudit,
  mockLogAudit,
  mockAuth0Middleware,
  mockAuth0GetSession,
  mockAuth0ClientArgs,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockWithTransaction: vi.fn(),
  mockGetCurrentUserResolution: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockRequireApiRole: vi.fn(),
  mockRequireApiStudioAccess: vi.fn(),
  mockCanManageCourse: vi.fn(),
  mockCanAccessCourseAsStudent: vi.fn(async () => false),
  mockLessonBelongsToCourse: vi.fn(),
  mockGetCourseIdForLesson: vi.fn(),
  mockIsAiConfigured: vi.fn(),
  mockRevokeAllUserSessionCaches: vi.fn(),
  mockInvalidateUserRbacCache: vi.fn(),
  mockRecordDeniedAuthAudit: vi.fn(async () => undefined),
  mockLogAudit: vi.fn(async () => undefined),
  mockAuth0Middleware: vi.fn(async () => NextResponse.next()),
  mockAuth0GetSession: vi.fn<
    () => Promise<{ user: { email: string; email_verified: boolean } } | null>
  >(async () => null),
  mockAuth0ClientArgs: [] as Array<Record<string, unknown>>,
}));

vi.mock("@auth0/nextjs-auth0/server", () => ({
  Auth0Client: vi.fn().mockImplementation((options: Record<string, unknown>) => {
    mockAuth0ClientArgs.push(options);
    return {
      middleware: mockAuth0Middleware,
      getSession: mockAuth0GetSession,
    };
  }),
}));

vi.mock("../db", () => ({
  query: mockQuery,
  withTransaction: mockWithTransaction,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../redis", () => ({
  getCacheRedis: vi.fn(() => {
    throw new Error("Redis mocked");
  }),
  getCachedRbacUser: vi.fn(async () => null),
  setCachedRbacUser: vi.fn(async () => undefined),
  registerUserSessionIndex: vi.fn(async () => undefined),
  unregisterUserSessionIndex: vi.fn(async () => undefined),
  revokeAllUserSessionCaches: mockRevokeAllUserSessionCaches,
  invalidateUserRbacCache: mockInvalidateUserRbacCache,
}));

vi.mock("../ai", () => ({
  isAiConfigured: mockIsAiConfigured,
  generateLessonDraft: vi.fn(),
  generateQuizDraft: vi.fn(),
  generateVideoScript: vi.fn(),
  generateVideoSupportPack: vi.fn(),
  generateVideoPracticePack: vi.fn(),
  generateInteractiveHtmlResource: vi.fn(),
}));

vi.mock("../google", () => ({
  createGoogleCalendarSession: vi.fn(),
  createGoogleDoc: vi.fn(),
  createGoogleSheet: vi.fn(),
  createGoogleSlides: vi.fn(),
  downloadGoogleDriveFile: vi.fn(),
  getActiveGoogleIntegration: vi.fn(),
  listGoogleDriveFiles: vi.fn(),
}));

vi.mock("../storage", () => ({
  putObject: vi.fn(async () => ({ key: "k", driver: "local", sizeBytes: 10 })),
  getActiveStorageDriver: vi.fn(() => "local"),
  getPresignedPutUrl: vi.fn(async () => null),
  getObjectBuffer: vi.fn(async () => Buffer.from("")),
  openLocalFileStat: vi.fn(),
  verifyMediaAccessToken: vi.fn(() => false),
}));

vi.mock("../queues", () => ({
  getVideoQueue: vi.fn(() => ({ add: vi.fn() })),
}));

vi.mock("../email", () => ({
  enqueueEmail: vi.fn(async () => "outbox-1"),
}));

vi.mock("../progress", () => ({
  recalculateEnrollmentAndMaybeIssueCertificate: vi.fn(async () => null),
}));

vi.mock("../permissions", () => ({
  canManageCourse: mockCanManageCourse,
  canAccessCourseAsStudent: mockCanAccessCourseAsStudent,
  lessonBelongsToCourse: mockLessonBelongsToCourse,
  moduleBelongsToCourse: vi.fn(async () => false),
  getCourseIdForLesson: mockGetCourseIdForLesson,
}));

vi.mock("../auth", async () => {
  const actual = await vi.importActual<typeof import("../auth")>("../auth");
  return {
    ...actual,
    getCurrentUserResolution: mockGetCurrentUserResolution,
    requireApiAuth: mockRequireApiAuth,
    requireApiRole: mockRequireApiRole,
    requireApiStudioAccess: mockRequireApiStudioAccess,
    recordDeniedAuthAudit: mockRecordDeniedAuthAudit,
  };
});

import { getAuth0Client, isAuth0Configured, resetAuth0ClientCache } from "../auth0";
import { resetEnvCache } from "../env";
import { middleware } from "../../middleware";
import { GET as postLoginGet } from "../../app/api/auth/post-login/route";
import { GET as adminTeachersGet, PATCH as adminTeachersPatch } from "../../app/api/admin/teachers/route";
import { POST as adminStudioAccessPost } from "../../app/api/admin/studio-access/route";
import { POST as studioProjectsPost } from "../../app/api/studio/projects/route";
import { PATCH as studioProjectPatch } from "../../app/api/studio/projects/[projectId]/route";
import { POST as studioUploadInitPost } from "../../app/api/studio/projects/[projectId]/uploads/init/route";
import { POST as studioUploadCompletePost } from "../../app/api/studio/projects/[projectId]/uploads/complete/route";
import { POST as aiGeneratePost } from "../../app/api/ai/generate/route";
import { POST as googleDrivePost } from "../../app/api/integrations/google/drive/route";
import { POST as teacherCurriculumPost } from "../../app/api/teach/courses/[id]/curriculum/route";
import { POST as teacherInteractionsPost } from "../../app/api/teach/courses/[id]/interactions/route";
import { POST as teacherAssessmentsPost } from "../../app/api/teach/courses/[id]/assessments/route";
import { POST as lessonSupportPost } from "../../app/api/teach/courses/[id]/lessons/[lessonId]/support/route";
import { POST as teacherUploadPost } from "../../app/api/teach/courses/[id]/upload/route";
import { POST as studentSubmitPost } from "../../app/api/learn/assessments/[id]/submit/route";
import { GET as certPdfGet } from "../../app/api/learn/certificates/[id]/pdf/route";
import { GET as mediaGet } from "../../app/api/media/[...key]/route";

const superadminUser = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "admin@frateli.edu",
  fullName: "Superadmin",
  role: "superadmin" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: true,
  storageQuotaBytes: 10000,
};

const teacherUser = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "docente@frateli.edu",
  fullName: "Docente",
  role: "teacher" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: false,
  storageQuotaBytes: 10000,
};

const studentUser = {
  id: "00000000-0000-4000-8000-000000000003",
  email: "estudiante@frateli.edu",
  fullName: "Estudiante",
  role: "student" as const,
  status: "active" as const,
  preferredLocale: "es" as const,
  videoEditorEnabled: false,
  storageQuotaBytes: 10000,
};

describe("Auth0 middleware, post-login callback, RBAC & Layer-3 route ownership", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...envBackup };
    resetEnvCache();
    resetAuth0ClientCache();
  });

  it("isAuth0Configured detects missing vs valid env vars, and middleware passes /auth/* and /api/* without redirecting", async () => {
    delete process.env.AUTH0_DOMAIN;
    delete process.env.AUTH0_CLIENT_ID;
    delete process.env.AUTH0_CLIENT_SECRET;
    delete process.env.AUTH0_SECRET;
    resetEnvCache();
    expect(isAuth0Configured()).toBe(false);

    process.env.APP_BASE_URL = "http://localhost:3000";
    process.env.AUTH0_DOMAIN = "https://frateli-test.us.auth0.com/";
    process.env.AUTH0_CLIENT_ID = "cid-123";
    process.env.AUTH0_CLIENT_SECRET = "csec-123";
    process.env.AUTH0_SECRET = "a".repeat(32);
    resetEnvCache();
    expect(isAuth0Configured()).toBe(true);

    const authRes = await middleware(new NextRequest("http://localhost:3000/auth/login"));
    expect(authRes.status).toBe(200);
    expect(mockAuth0Middleware).toHaveBeenCalledTimes(1);

    const apiRes = await middleware(new NextRequest("http://localhost:3000/api/admin/teachers"));
    expect(apiRes.status).toBe(200);

    const portalRedirect = await middleware(new NextRequest("http://localhost:3000/admin"));
    expect(portalRedirect.status).toBe(307);
    expect(portalRedirect.headers.get("location")).toBe(
      "http://localhost:3000/login?returnTo=%2Fadmin"
    );
  });

  it("Auth0Client onCallback redirects invalid/tampered /auth/callback errors to /login?error=auth_required instead of HTTP 500", async () => {
    process.env.APP_BASE_URL = "http://localhost:3000";
    process.env.AUTH0_DOMAIN = "frateli-test.us.auth0.com";
    process.env.AUTH0_CLIENT_ID = "cid-123";
    process.env.AUTH0_CLIENT_SECRET = "csec-123";
    process.env.AUTH0_SECRET = "a".repeat(32);
    resetEnvCache();
    mockAuth0ClientArgs.length = 0;

    expect(getAuth0Client()).not.toBeNull();
    const clientOptions = mockAuth0ClientArgs[mockAuth0ClientArgs.length - 1] as {
      onCallback?: (
        error: Error | null,
        ctx: { appBaseUrl?: string; returnTo?: string },
        session: unknown
      ) => Promise<NextResponse>;
    };
    expect(typeof clientOptions?.onCallback).toBe("function");

    // 1. Direct hook behavior: error with empty ctx falls back to baseUrl and redirects to /login?error=auth_required
    const errRedirect = await clientOptions.onCallback!(
      new Error("Invalid state"),
      {},
      null
    );
    expect(errRedirect.status).toBe(307);
    expect(errRedirect.headers.get("location")).toBe(
      "http://localhost:3000/login?error=auth_required"
    );

    // 2. Direct hook behavior: success preserves same-origin returnTo and blocks cross-origin returnTo
    const okSameOrigin = await clientOptions.onCallback!(
      null,
      { appBaseUrl: "http://localhost:3000", returnTo: "/api/auth/post-login?returnTo=%2Fadmin" },
      null
    );
    expect(okSameOrigin.status).toBe(307);
    expect(okSameOrigin.headers.get("location")).toBe(
      "http://localhost:3000/api/auth/post-login?returnTo=%2Fadmin"
    );

    const okCrossOrigin = await clientOptions.onCallback!(
      null,
      { appBaseUrl: "http://localhost:3000", returnTo: "https://evil.example/steal" },
      null
    );
    expect(okCrossOrigin.status).toBe(307);
    expect(okCrossOrigin.headers.get("location")).toBe(
      "http://localhost:3000/api/auth/post-login"
    );

    // 3. Real Auth0Client middleware on tampered & missing-state /auth/callback requests
    const actualSdk = await vi.importActual<typeof import("@auth0/nextjs-auth0/server")>(
      "@auth0/nextjs-auth0/server"
    );
    const realClient = new actualSdk.Auth0Client(clientOptions as never);

    const tamperedRes = await realClient.middleware(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied&state=tampered")
    );
    expect(tamperedRes.status).not.toBe(500);
    expect(tamperedRes.status).toBe(307);
    expect(tamperedRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=auth_required"
    );

    const missingStateRes = await realClient.middleware(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied")
    );
    expect(missingStateRes.status).not.toBe(500);
    expect(missingStateRes.status).toBe(307);
    expect(missingStateRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=auth_required"
    );
  });

  it("GET /api/auth/post-login routes active Auth0 user and blocks suspended/invited/uninvited emails", async () => {
    process.env.APP_BASE_URL = "http://localhost:3000";
    process.env.AUTH0_DOMAIN = "frateli-test.us.auth0.com";
    process.env.AUTH0_CLIENT_ID = "cid-123";
    process.env.AUTH0_CLIENT_SECRET = "csec-123";
    process.env.AUTH0_SECRET = "a".repeat(32);
    resetEnvCache();

    // Active superadmin with returnTo=/admin/courses
    mockAuth0GetSession.mockResolvedValueOnce({
      user: { email: "Admin@Frateli.Edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: superadminUser.id }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: superadminUser.id,
            email: superadminUser.email,
            full_name: superadminUser.fullName,
            role: "superadmin",
            status: "active",
            preferred_locale: "es",
            video_editor_enabled: true,
            storage_quota_bytes: "10000",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const okRes = await postLoginGet(
      new NextRequest("http://localhost:3000/api/auth/post-login?returnTo=/admin/courses")
    );
    expect(okRes.status).toBe(307);
    expect(okRes.headers.get("location")).toBe("http://localhost:3000/admin/courses");

    // Uninvited email -> /login?error=uninvited + audit log
    mockAuth0GetSession.mockResolvedValueOnce({
      user: { email: "unknown@evil.com", email_verified: true },
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const uninvitedRes = await postLoginGet(
      new NextRequest("http://localhost:3000/api/auth/post-login")
    );
    expect(uninvitedRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=uninvited"
    );
    expect(mockRecordDeniedAuthAudit).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "uninvited", email: "unknown@evil.com" })
    );

    // Suspended email -> /login?error=account_suspended + audit log
    const suspendedId = "00000000-0000-4000-8000-000000000004";
    mockAuth0GetSession.mockResolvedValueOnce({
      user: { email: "suspended@frateli.edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: suspendedId }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: suspendedId,
            email: "suspended@frateli.edu",
            full_name: "Suspended Teacher",
            role: "teacher",
            status: "suspended",
            preferred_locale: "es",
            video_editor_enabled: false,
            storage_quota_bytes: "10000",
          },
        ],
        rowCount: 1,
      });
    const suspendedRes = await postLoginGet(
      new NextRequest("http://localhost:3000/api/auth/post-login")
    );
    expect(suspendedRes.status).toBe(307);
    expect(suspendedRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=account_suspended"
    );
    expect(mockRecordDeniedAuthAudit).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "suspended", provider: "auth0" })
    );

    // Invited (not activated) email -> /login?error=invite_pending + audit log
    const invitedId = "00000000-0000-4000-8000-000000000005";
    mockAuth0GetSession.mockResolvedValueOnce({
      user: { email: "invited@frateli.edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: invitedId }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: invitedId,
            email: "invited@frateli.edu",
            full_name: "Invited Teacher",
            role: "teacher",
            status: "invited",
            preferred_locale: "es",
            video_editor_enabled: false,
            storage_quota_bytes: "10000",
          },
        ],
        rowCount: 1,
      });
    const invitedRes = await postLoginGet(
      new NextRequest("http://localhost:3000/api/auth/post-login")
    );
    expect(invitedRes.status).toBe(307);
    expect(invitedRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=invite_pending"
    );
    expect(mockRecordDeniedAuthAudit).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "invited_not_activated", provider: "auth0" })
    );
  });

  it("enforces 401 vs 403 on admin and studio API routes", async () => {
    mockRequireApiRole.mockResolvedValueOnce({
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await adminTeachersGet()).status).toBe(401);

    mockRequireApiRole.mockResolvedValueOnce({
      response: NextResponse.json({ error: "Forbidden", code: "forbidden" }, { status: 403 }),
    });
    expect((await adminTeachersGet()).status).toBe(403);

    mockRequireApiStudioAccess.mockResolvedValueOnce({
      response: NextResponse.json(
        { error: "Video Studio access not enabled", code: "studio_locked" },
        { status: 403 }
      ),
    });
    const studioRes = await studioProjectsPost(
      new NextRequest("http://localhost:3000/api/studio/projects", {
        method: "POST",
        body: JSON.stringify({ title: "Demo" }),
      })
    );
    expect(studioRes.status).toBe(403);
  });

  it("PATCH /api/admin/teachers with suspended revokes PG user_sessions and Redis caches", async () => {
    mockRequireApiRole.mockResolvedValueOnce({ user: superadminUser });
    mockQuery.mockResolvedValue({ rows: [{ id: teacherUser.id }], rowCount: 1 });

    const res = await adminTeachersPatch(
      new NextRequest("http://localhost:3000/api/admin/teachers", {
        method: "PATCH",
        body: JSON.stringify({
          teacherId: teacherUser.id,
          status: "suspended",
          reason: "Security policy violation",
        }),
      })
    );
    expect(res.status).toBe(200);
    expect(
      mockQuery.mock.calls.some((c) => String(c[0]).includes("UPDATE user_sessions SET revoked_at"))
    ).toBe(true);
    expect(mockRevokeAllUserSessionCaches).toHaveBeenCalledWith(teacherUser.id);
    expect(mockInvalidateUserRbacCache).toHaveBeenCalledWith(teacherUser.id);
  });

  it("PATCH /api/admin/teachers returns 404 without revoking or auditing when teacherId does not match a teacher", async () => {
    mockRequireApiRole.mockResolvedValueOnce({ user: superadminUser });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const res = await adminTeachersPatch(
      new NextRequest("http://localhost:3000/api/admin/teachers", {
        method: "PATCH",
        body: JSON.stringify({
          teacherId: "00000000-0000-4000-8000-000000000099",
          status: "suspended",
          reason: "Non-existent teacher check",
        }),
      })
    );
    expect(res.status).toBe(404);
    expect(mockRevokeAllUserSessionCaches).not.toHaveBeenCalled();
    expect(mockInvalidateUserRbacCache).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("enforces Layer-3 course/lesson ownership across AI, Google Drive, Teacher Assessments, and Studio Upload Complete", async () => {
    const otherCourseId = "99999999-9999-4999-8999-999999999999";
    const otherLessonId = "88888888-8888-4888-8888-888888888888";
    const projectAId = "55555555-5555-4555-8555-555555555555";
    const ownedAssetId = "66666666-6666-4666-8666-666666666666";

    // 1. POST /api/ai/generate (lesson mode with unassigned courseId -> 403)
    mockRequireApiRole.mockResolvedValueOnce({ user: teacherUser });
    mockIsAiConfigured.mockResolvedValueOnce(true);
    mockCanManageCourse.mockResolvedValueOnce(false);
    const aiRes = await aiGeneratePost(
      new NextRequest("http://localhost:3000/api/ai/generate", {
        method: "POST",
        body: JSON.stringify({
          mode: "lesson",
          courseId: otherCourseId,
          topic: "Accessible HTML",
        }),
      })
    );
    expect(aiRes.status).toBe(403);

    // 2. POST /api/integrations/google/drive (create_doc on unassigned lesson -> 403)
    mockRequireApiRole.mockResolvedValueOnce({ user: teacherUser });
    mockGetCourseIdForLesson.mockResolvedValueOnce(otherCourseId);
    mockCanManageCourse.mockResolvedValueOnce(false);
    const driveRes = await googleDrivePost(
      new NextRequest("http://localhost:3000/api/integrations/google/drive", {
        method: "POST",
        body: JSON.stringify({
          action: "create_doc",
          lessonId: otherLessonId,
          title: "Notes",
          bodyText: "Hello",
        }),
      })
    );
    expect(driveRes.status).toBe(403);

    // 3. POST /api/teach/courses/[id]/assessments (grade_submission for another course's submissionId -> 403)
    mockRequireApiAuth.mockResolvedValueOnce({ user: teacherUser });
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const gradeRes = await teacherAssessmentsPost(
      new NextRequest(`http://localhost:3000/api/teach/courses/${otherCourseId}/assessments`, {
        method: "POST",
        body: JSON.stringify({
          action: "grade_submission",
          submissionId: "77777777-7777-4777-8777-777777777777",
          manualScore: 10,
          finalScorePct: 90,
          passed: true,
        }),
      }),
      { params: Promise.resolve({ id: otherCourseId }) }
    );
    expect(gradeRes.status).toBe(403);

    // 4. POST /api/studio/projects/[projectId]/uploads/complete (lessonId from another course -> 403)
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            owner_id: teacherUser.id,
            latest_asset_id: ownedAssetId,
            lesson_id: null,
            content_locale: "es",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: ownedAssetId }],
        rowCount: 1,
      });
    mockGetCourseIdForLesson.mockResolvedValueOnce(otherCourseId);
    mockCanManageCourse.mockResolvedValueOnce(false);
    const completeRes = await studioUploadCompletePost(
      new NextRequest(`http://localhost:3000/api/studio/projects/${projectAId}/uploads/complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetId: ownedAssetId,
          lessonId: otherLessonId,
        }),
      }),
      { params: Promise.resolve({ projectId: projectAId }) }
    );
    expect(completeRes.status).toBe(403);
  });

  it("blocks foreign assetId IDOR and malformed UUIDs on POST /api/studio/projects/[projectId]/uploads/complete", async () => {
    const projectAId = "55555555-5555-4555-8555-555555555555";
    const ownedAssetId = "66666666-6666-4666-8666-666666666666";
    const foreignAssetId = "77777777-7777-4777-8777-777777777777";
    const ownedLessonId = "12121212-1212-4121-8121-121212121212";

    // 1. Malformed projectId -> 400 with zero SQL queries
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    const badProjRes = await studioUploadCompletePost(
      new NextRequest("http://localhost:3000/api/studio/projects/not-a-uuid/uploads/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId: ownedAssetId }),
      }),
      { params: Promise.resolve({ projectId: "not-a-uuid" }) }
    );
    expect(badProjRes.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();

    // 2. Foreign assetId belonging to another project/owner -> 403 with zero mutations
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            owner_id: teacherUser.id,
            latest_asset_id: ownedAssetId,
            lesson_id: ownedLessonId,
            content_locale: "es",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const idorRes = await studioUploadCompletePost(
      new NextRequest(`http://localhost:3000/api/studio/projects/${projectAId}/uploads/complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetId: foreignAssetId,
          lessonId: ownedLessonId,
          vttText: "WEBVTT\n\n00:00.000 --> 00:01.000\nHi",
        }),
      }),
      { params: Promise.resolve({ projectId: projectAId }) }
    );
    expect(idorRes.status).toBe(403);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    const executedSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n");
    expect(executedSql).toContain("FROM video_assets");
    expect(executedSql).not.toContain("UPDATE video_assets");
    expect(executedSql).not.toContain("UPDATE video_projects");
    expect(executedSql).not.toContain("UPDATE lessons");
    expect(executedSql).not.toContain("INSERT INTO video_jobs");
  });

  it("blocks student submission on unpublished quiz and dropped enrollments", async () => {
    const assessmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const courseId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    mockRequireApiAuth.mockResolvedValueOnce({ user: studentUser });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const unpubRes = await studentSubmitPost(
      new NextRequest(`http://localhost:3000/api/learn/assessments/${assessmentId}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: {} }),
      }),
      { params: Promise.resolve({ id: assessmentId }) }
    );
    expect(unpubRes.status).toBe(404);
    expect(String(mockQuery.mock.calls[0]?.[0])).toContain("is_published = true");

    // Dropped or missing enrollment -> 403
    mockRequireApiAuth.mockResolvedValueOnce({ user: studentUser });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: assessmentId,
            course_id: courseId,
            assessment_type: "graded",
            passing_score_pct: "70.00",
            max_attempts: 3,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const droppedRes = await studentSubmitPost(
      new NextRequest(`http://localhost:3000/api/learn/assessments/${assessmentId}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: {} }),
      }),
      { params: Promise.resolve({ id: assessmentId }) }
    );
    expect(droppedRes.status).toBe(403);
    expect(String(mockQuery.mock.calls[2]?.[0])).toContain("status <> 'dropped'");
  });

  it("blocks cross-course parentId in POST /api/teach/courses/[id]/interactions", async () => {
    const courseAId = "11111111-1111-4111-8111-111111111111";
    const foreignParentId = "22222222-2222-4222-8222-222222222222";

    mockRequireApiAuth.mockResolvedValueOnce({ user: studentUser });
    mockCanAccessCourseAsStudent.mockResolvedValueOnce(true);
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const res = await teacherInteractionsPost(
      new NextRequest(`http://localhost:3000/api/teach/courses/${courseAId}/interactions`, {
        method: "POST",
        body: JSON.stringify({
          action: "post_discussion",
          parentId: foreignParentId,
          body: "Cross-course reply attempt",
        }),
      }),
      { params: Promise.resolve({ id: courseAId }) }
    );

    expect(res.status).toBe(403);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const executedSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n");
    expect(executedSql).toContain("FROM course_discussions");
    expect(executedSql).not.toContain("INSERT INTO course_discussions");
  });

  it("rejects malformed UUID params with 400 before querying PG and handles malformed /api/media/%ZZ", async () => {
    const validUuid = "33333333-3333-4333-8333-333333333333";

    mockRequireApiStudioAccess.mockResolvedValue({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    expect(
      (
        await studioProjectPatch(
          new NextRequest("http://localhost:3000/api/studio/projects/not-a-uuid", {
            method: "PATCH",
            body: JSON.stringify({ title: "X" }),
          }),
          { params: Promise.resolve({ projectId: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await studioUploadInitPost(
          new NextRequest("http://localhost:3000/api/studio/projects/not-a-uuid/uploads/init", {
            method: "POST",
            body: JSON.stringify({ fileName: "demo.webm" }),
          }),
          { params: Promise.resolve({ projectId: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    mockRequireApiAuth.mockResolvedValue({ user: teacherUser });
    expect(
      (
        await teacherCurriculumPost(
          new NextRequest("http://localhost:3000/api/teach/courses/not-a-uuid/curriculum", {
            method: "POST",
            body: JSON.stringify({ action: "create_module", titleEs: "M", titleEn: "M" }),
          }),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await teacherInteractionsPost(
          new NextRequest("http://localhost:3000/api/teach/courses/not-a-uuid/interactions", {
            method: "POST",
            body: JSON.stringify({ action: "post_discussion", body: "Hi" }),
          }),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await teacherAssessmentsPost(
          new NextRequest("http://localhost:3000/api/teach/courses/not-a-uuid/assessments", {
            method: "POST",
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await lessonSupportPost(
          new NextRequest(
            `http://localhost:3000/api/teach/courses/${validUuid}/lessons/not-a-uuid/support`,
            {
              method: "POST",
              body: JSON.stringify({ supportMdEs: "Hi" }),
            }
          ),
          { params: Promise.resolve({ id: validUuid, lessonId: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await teacherUploadPost(
          new NextRequest("http://localhost:3000/api/teach/courses/not-a-uuid/upload", {
            method: "POST",
          }),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await studentSubmitPost(
          new NextRequest("http://localhost:3000/api/learn/assessments/not-a-uuid/submit", {
            method: "POST",
            body: JSON.stringify({ answers: {} }),
          }),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await certPdfGet(
          new NextRequest("http://localhost:3000/api/learn/certificates/not-a-uuid/pdf"),
          { params: Promise.resolve({ id: "not-a-uuid" }) }
        )
      ).status
    ).toBe(400);

    expect(mockQuery).not.toHaveBeenCalled();

    // Malformed percent-encoding in /api/media/%ZZ -> 400
    const mediaRes = await mediaGet(
      new NextRequest("http://localhost:3000/api/media/%25ZZ"),
      { params: Promise.resolve({ key: ["%ZZ"] }) }
    );
    expect(mediaRes.status).toBe(400);
  });

  it("enforces stale course authorization and explicit null unlinking on PATCH /api/studio/projects/[projectId], sanitizes upload ext, and scopes studio-access requestId by teacher_id", async () => {
    const projectId = "55555555-5555-4555-8555-555555555555";
    const courseId = "99999999-9999-4999-8999-999999999999";
    const requestId = "44444444-4444-4444-8444-444444444444";

    // 1. Stale project.course_id check when teacher was unassigned -> 403
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    mockQuery.mockResolvedValueOnce({
      rows: [{ owner_id: teacherUser.id, course_id: courseId }],
      rowCount: 1,
    });
    mockCanManageCourse.mockResolvedValueOnce(false);
    const staleRes = await studioProjectPatch(
      new NextRequest(`http://localhost:3000/api/studio/projects/${projectId}`, {
        method: "PATCH",
        body: JSON.stringify({ title: "Updated" }),
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(staleRes.status).toBe(403);

    // 2. Explicit null unlinking sets course_id/lesson_id flags to true with null
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ owner_id: teacherUser.id, course_id: courseId }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const unlinkRes = await studioProjectPatch(
      new NextRequest(`http://localhost:3000/api/studio/projects/${projectId}`, {
        method: "PATCH",
        body: JSON.stringify({ courseId: null, lessonId: null }),
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(unlinkRes.status).toBe(200);
    const updateProjCall = mockQuery.mock.calls[2];
    expect(String(updateProjCall?.[0])).toContain("CASE WHEN $3 THEN $4 ELSE course_id END");
    expect(updateProjCall?.[1]).toEqual([projectId, null, true, null, true, null, null]);

    // 3. uploads/init sanitizes fileName extension
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: { ...teacherUser, videoEditorEnabled: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ owner_id: teacherUser.id }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const initRes = await studioUploadInitPost(
      new NextRequest(`http://localhost:3000/api/studio/projects/${projectId}/uploads/init`, {
        method: "POST",
        body: JSON.stringify({ fileName: "a.webm/../../other/key" }),
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { rawKey: string };
    expect(initJson.rawKey).not.toContain("..");
    expect(initJson.rawKey.split("/")).toHaveLength(3);

    // 4. admin/studio-access scopes capability_requests update with teacher_id = $5
    mockRequireApiRole.mockResolvedValueOnce({ user: superadminUser });
    mockWithTransaction.mockImplementationOnce(async (fn: (c: { query: typeof mockQuery }) => Promise<unknown>) =>
      fn({ query: mockQuery })
    );
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: teacherUser.id,
            email: teacherUser.email,
            full_name: teacherUser.fullName,
            role: "teacher",
            preferred_locale: "es",
            video_editor_enabled: false,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const accessRes = await adminStudioAccessPost(
      new NextRequest("http://localhost:3000/api/admin/studio-access", {
        method: "POST",
        body: JSON.stringify({
          teacherId: teacherUser.id,
          enabled: true,
          reason: "Approved video studio access",
          requestId,
        }),
      })
    );
    expect(accessRes.status).toBe(200);
    const reqUpdateCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("UPDATE capability_requests")
    );
    expect(String(reqUpdateCall?.[0])).toContain("AND teacher_id = $5");
    expect(reqUpdateCall?.[1]?.[4]).toBe(teacherUser.id);
  });

  it("middleware preserves cookie and request headers when applying ?lang= override with Auth0 configured", async () => {
    process.env.APP_BASE_URL = "http://localhost:3000";
    process.env.AUTH0_DOMAIN = "frateli-test.us.auth0.com";
    process.env.AUTH0_CLIENT_ID = "cid-123";
    process.env.AUTH0_CLIENT_SECRET = "csec-123";
    process.env.AUTH0_SECRET = "a".repeat(32);
    resetEnvCache();

    const req = new NextRequest("http://localhost:3000/learn/courses/abc?lang=en", {
      headers: {
        cookie: "frateli_session=session-token-123",
        "accept-language": "es-419,es;q=0.9",
      },
    });
    const res = await middleware(req);
    expect(res.status).toBe(200);
    const overrides = (res.headers.get("x-middleware-override-headers") || "")
      .split(",")
      .map((s) => s.trim());
    expect(overrides).toContain("x-frateli-locale");
    expect(overrides).toContain("cookie");
    expect(res.headers.get("x-middleware-request-x-frateli-locale")).toBe("en");
    expect(res.headers.get("x-middleware-request-cookie")).toBe(
      "frateli_session=session-token-123"
    );
    expect(res.cookies.get("frateli_locale")?.value).toBe("en");
  });
});
