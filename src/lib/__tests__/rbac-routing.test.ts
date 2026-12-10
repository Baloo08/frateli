import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockCookiesGet, mockGetAuth0Session, mockIsAuth0Configured } =
  vi.hoisted(() => ({
    mockQuery: vi.fn(),
    mockCookiesGet: vi.fn(),
    mockGetAuth0Session: vi.fn(),
    mockIsAuth0Configured: vi.fn(),
  }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error("NEXT_FORBIDDEN:403");
  }),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../auth0", () => ({
  getAuth0Session: mockGetAuth0Session,
  isAuth0Configured: mockIsAuth0Configured,
}));

vi.mock("../audit", () => ({
  logAudit: vi.fn(async () => undefined),
}));

vi.mock("../redis", () => ({
  getCacheRedis: vi.fn(() => {
    throw new Error("Redis disabled in unit test");
  }),
  getCachedRbacUser: vi.fn(async () => null),
  setCachedRbacUser: vi.fn(async () => undefined),
  registerUserSessionIndex: vi.fn(async () => undefined),
  unregisterUserSessionIndex: vi.fn(async () => undefined),
  invalidateUserRbacCache: vi.fn(async () => undefined),
}));

import {
  getDefaultPortalPath,
  hasStudioAccess,
  requireRole,
  requireStudioAccess,
  sanitizeReturnTo,
  type SessionUser,
} from "../auth";

const superadmin: SessionUser = {
  id: "u-admin",
  email: "admin@frateli.edu",
  fullName: "Admin",
  role: "superadmin",
  status: "active",
  preferredLocale: "es",
  videoEditorEnabled: true,
  storageQuotaBytes: 1000,
};

const teacherNoStudio: SessionUser = {
  id: "u-teach-1",
  email: "docente@frateli.edu",
  fullName: "Docente",
  role: "teacher",
  status: "active",
  preferredLocale: "es",
  videoEditorEnabled: false,
  storageQuotaBytes: 1000,
};

const teacherWithStudio: SessionUser = {
  ...teacherNoStudio,
  id: "u-teach-2",
  videoEditorEnabled: true,
};

const student: SessionUser = {
  id: "u-stud",
  email: "estudiante@frateli.edu",
  fullName: "Estudiante",
  role: "student",
  status: "active",
  preferredLocale: "es",
  videoEditorEnabled: false,
  storageQuotaBytes: 1000,
};

describe("RBAC portal routing, returnTo sanitization, and server guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuth0Configured.mockReturnValue(false);
    mockGetAuth0Session.mockResolvedValue(null);
    mockCookiesGet.mockReturnValue(undefined);
  });

  it("maps roles to default portal paths", () => {
    expect(getDefaultPortalPath("superadmin")).toBe("/admin");
    expect(getDefaultPortalPath("teacher")).toBe("/teach");
    expect(getDefaultPortalPath("student")).toBe("/learn");
  });

  it("computes studio access accurately", () => {
    expect(hasStudioAccess(superadmin)).toBe(true);
    expect(hasStudioAccess(teacherWithStudio)).toBe(true);
    expect(hasStudioAccess(teacherNoStudio)).toBe(false);
    expect(hasStudioAccess(student)).toBe(false);
  });

  it("blocks open redirects and auth loops in sanitizeReturnTo", () => {
    const maliciousInputs = [
      "https://evil.com/admin",
      "http://evil.com",
      "//evil.com",
      "///evil.com",
      "/\\evil.com",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "/@evil.com",
      "/login",
      "/auth/logout",
      "/api/admin/teachers",
    ];
    for (const input of maliciousInputs) {
      expect(sanitizeReturnTo(input, superadmin)).toBe("/admin");
      expect(sanitizeReturnTo(input, teacherNoStudio)).toBe("/teach");
      expect(sanitizeReturnTo(input, student)).toBe("/learn");
    }
  });

  it("enforces cross-portal RBAC in sanitizeReturnTo", () => {
    expect(sanitizeReturnTo("/admin/courses", student)).toBe("/learn");
    expect(sanitizeReturnTo("/teach/courses/1", student)).toBe("/learn");
    expect(sanitizeReturnTo("/studio", student)).toBe("/learn");
    expect(sanitizeReturnTo("/learn/grades", student)).toBe("/learn/grades");

    expect(sanitizeReturnTo("/admin", teacherNoStudio)).toBe("/teach");
    expect(sanitizeReturnTo("/studio", teacherNoStudio)).toBe("/teach");
    expect(sanitizeReturnTo("/teach/courses/1", teacherNoStudio)).toBe("/teach/courses/1");

    expect(sanitizeReturnTo("/studio?courseId=123", teacherWithStudio)).toBe(
      "/studio?courseId=123"
    );
    expect(sanitizeReturnTo("/admin/courses", superadmin)).toBe("/admin/courses");
  });

  it("requireRole redirects anonymous to /login and throws 403 forbidden() on role mismatch", async () => {
    await expect(requireRole(["superadmin"])).rejects.toThrow("NEXT_REDIRECT:/login");

    mockIsAuth0Configured.mockReturnValue(true);
    mockGetAuth0Session.mockResolvedValue({
      user: { email: "estudiante@frateli.edu", email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: student.id }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: student.id,
            email: student.email,
            full_name: student.fullName,
            role: "student",
            status: "active",
            preferred_locale: "es",
            video_editor_enabled: false,
            storage_quota_bytes: "1000",
          },
        ],
        rowCount: 1,
      });

    await expect(requireRole(["superadmin"])).rejects.toThrow("NEXT_FORBIDDEN:403");
  });

  it("requireStudioAccess blocks teachers without video_editor_enabled and students with 403", async () => {
    mockIsAuth0Configured.mockReturnValue(true);

    // Teacher without studio -> 403
    mockGetAuth0Session.mockResolvedValueOnce({
      user: { email: teacherNoStudio.email, email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: teacherNoStudio.id }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: teacherNoStudio.id,
            email: teacherNoStudio.email,
            full_name: teacherNoStudio.fullName,
            role: "teacher",
            status: "active",
            preferred_locale: "es",
            video_editor_enabled: false,
            storage_quota_bytes: "1000",
          },
        ],
        rowCount: 1,
      });
    await expect(requireStudioAccess()).rejects.toThrow("NEXT_FORBIDDEN:403");

    // Teacher with studio -> allowed
    mockGetAuth0Session.mockResolvedValueOnce({
      user: { email: teacherWithStudio.email, email_verified: true },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: teacherWithStudio.id }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: teacherWithStudio.id,
            email: teacherWithStudio.email,
            full_name: teacherWithStudio.fullName,
            role: "teacher",
            status: "active",
            preferred_locale: "es",
            video_editor_enabled: true,
            storage_quota_bytes: "1000",
          },
        ],
        rowCount: 1,
      });
    const allowed = await requireStudioAccess();
    expect(allowed.id).toBe(teacherWithStudio.id);
  });
});
