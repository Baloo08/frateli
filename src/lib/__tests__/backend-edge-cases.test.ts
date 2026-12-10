import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

(globalThis as unknown as { React: typeof React }).React = React;

const {
  mockQuery,
  mockRequireApiAuth,
  mockRequireApiRole,
  mockRequireRole,
  mockLogAudit,
  mockRecalculate,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockRequireApiRole: vi.fn(),
  mockRequireRole: vi.fn(),
  mockLogAudit: vi.fn(async () => undefined),
  mockRecalculate: vi.fn(async () => ({ certificate: null })),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../auth", () => ({
  requireApiAuth: mockRequireApiAuth,
  requireApiRole: mockRequireApiRole,
  requireRole: mockRequireRole,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../progress", () => ({
  recalculateEnrollmentAndMaybeIssueCertificate: mockRecalculate,
}));

vi.mock("@/i18n", () => ({
  getLocale: vi.fn(async () => "en"),
  getMessages: vi.fn(() => ({
    admin: { audit: "Audit Logs" },
  })),
}));

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "app-shell" }, children),
}));

vi.mock("@/components/AdminAuditClient", () => ({
  AdminAuditClient: () => React.createElement("div", { "data-testid": "audit-client" }),
}));

import { parseAuditDateBound } from "../audit-filters";
import { POST as submitPost } from "../../app/api/learn/assessments/[id]/submit/route";
import { POST as enrollPost } from "../../app/api/learn/enroll/route";
import { GET as auditGet } from "../../app/api/admin/audit/route";
import AdminAuditPage from "../../app/admin/audit/page";

const STUDENT = {
  id: "00000000-0000-4000-8000-000000000010",
  email: "student@frateli.edu",
  fullName: "Student Demo",
  role: "student" as const,
  status: "active" as const,
  preferredLocale: "en" as const,
  videoEditorEnabled: false,
  storageQuotaBytes: 0,
  timeZone: "UTC",
};

const SUPERADMIN = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "admin@frateli.edu",
  fullName: "Admin Demo",
  role: "superadmin" as const,
  status: "active" as const,
  preferredLocale: "en" as const,
  videoEditorEnabled: true,
  storageQuotaBytes: 0,
  timeZone: "UTC",
};

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const ASSESSMENT_ID = "22222222-2222-4222-8222-222222222222";
const ENROLLMENT_ID = "33333333-3333-4333-8333-333333333333";
const QUESTION_ID = "44444444-4444-4444-8444-444444444444";

describe("M2 backend edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("assessment submit numeric-string option labels vs index answers", () => {
    function setupSubmitMocks(question: {
      question_type: string;
      options_json: unknown;
      correct_answer_json: unknown;
    }) {
      mockRequireApiAuth.mockResolvedValueOnce({ user: STUDENT });
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: ASSESSMENT_ID,
              course_id: COURSE_ID,
              assessment_type: "graded",
              passing_score_pct: "70",
              max_attempts: 5,
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ count: "0" }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [
            {
              id: QUESTION_ID,
              question_type: question.question_type,
              options_json: question.options_json,
              correct_answer_json: question.correct_answer_json,
              explanation_es: null,
              explanation_en: null,
              points: "10",
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ id: "sub-1" }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    }

    it.each([
      { label: "option text labels", given: ["30", "10"], expectedScore: 100, expectedPassed: true },
      { label: "numeric indices", given: [2, 0], expectedScore: 100, expectedPassed: true },
      { label: "stringified indices", given: ["2", "0"], expectedScore: 100, expectedPassed: true },
      { label: "wrong option labels", given: ["10", "20"], expectedScore: 0, expectedPassed: false },
    ])("multi_choice grades $label accurately with numeric-string options", async ({ given, expectedScore, expectedPassed }) => {
      setupSubmitMocks({
        question_type: "multi_choice",
        options_json: { es: ["10", "20", "30"], en: ["10", "20", "30"] },
        correct_answer_json: [0, 2],
      });

      const res = await submitPost(
        new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
          method: "POST",
          body: JSON.stringify({ answers: { [QUESTION_ID]: given } }),
        }),
        { params: Promise.resolve({ id: ASSESSMENT_ID }) }
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as { finalScorePct: number; passed: boolean };
      expect(data.finalScorePct).toBe(expectedScore);
      expect(data.passed).toBe(expectedPassed);
    });

    it("single_choice does not false-positive when label '1' (index 0) is submitted against correct index 1 (label '2')", async () => {
      setupSubmitMocks({
        question_type: "single_choice",
        options_json: { es: ["1", "2", "3"], en: ["1", "2", "3"] },
        correct_answer_json: 1,
      });

      const wrongRes = await submitPost(
        new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
          method: "POST",
          body: JSON.stringify({ answers: { [QUESTION_ID]: "1" } }),
        }),
        { params: Promise.resolve({ id: ASSESSMENT_ID }) }
      );
      expect(wrongRes.status).toBe(200);
      const wrongData = (await wrongRes.json()) as { finalScorePct: number; passed: boolean };
      expect(wrongData.finalScorePct).toBe(0);
      expect(wrongData.passed).toBe(false);

      setupSubmitMocks({
        question_type: "single_choice",
        options_json: { es: ["1", "2", "3"], en: ["1", "2", "3"] },
        correct_answer_json: 1,
      });

      const rightRes = await submitPost(
        new NextRequest(`http://localhost/api/learn/assessments/${ASSESSMENT_ID}/submit`, {
          method: "POST",
          body: JSON.stringify({ answers: { [QUESTION_ID]: "2" } }),
        }),
        { params: Promise.resolve({ id: ASSESSMENT_ID }) }
      );
      expect(rightRes.status).toBe(200);
      const rightData = (await rightRes.json()) as { finalScorePct: number; passed: boolean };
      expect(rightData.finalScorePct).toBe(100);
      expect(rightData.passed).toBe(true);
    });
  });

  describe("self-enroll preserves completed status on ON CONFLICT", () => {
    it("uses conditional status CASE on ON CONFLICT and returns preserved completed status", async () => {
      mockRequireApiAuth.mockResolvedValueOnce({ user: STUDENT });
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: COURSE_ID }], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ id: ENROLLMENT_ID, status: "completed" }],
          rowCount: 1,
        });

      const res = await enrollPost(
        new NextRequest("http://localhost/api/learn/enroll", {
          method: "POST",
          body: JSON.stringify({ courseId: COURSE_ID }),
        })
      );

      expect(res.status).toBe(201);
      const data = (await res.json()) as { ok: boolean; enrollmentId: string; status: string };
      expect(data).toEqual({ ok: true, enrollmentId: ENROLLMENT_ID, status: "completed" });

      const insertSql = String(mockQuery.mock.calls[1]?.[0]);
      expect(insertSql).toContain(
        "CASE WHEN enrollments.status = 'dropped' THEN 'active' ELSE enrollments.status END"
      );
      expect(insertSql).not.toContain("DO UPDATE SET status = 'active'");
    });
  });

  describe("audit date bounds and CSV newline formula neutralization", () => {
    it("parseAuditDateBound handles inclusive UTC day bounds, explicit timestamps, and rejects invalid rollover dates", () => {
      expect(parseAuditDateBound("2026-12-02", "from")?.toISOString()).toBe(
        "2026-12-02T00:00:00.000Z"
      );
      expect(parseAuditDateBound("2026-12-02", "to")?.toISOString()).toBe(
        "2026-12-02T23:59:59.999Z"
      );
      expect(parseAuditDateBound("2026-12-02T14:30:00Z", "to")?.toISOString()).toBe(
        "2026-12-02T14:30:00.000Z"
      );
      expect(parseAuditDateBound("2026-02-30", "to")).toBeNull();
      expect(parseAuditDateBound("2026-02-30T12:00:00Z", "to")).toBeNull();
      expect(parseAuditDateBound("2026-02-29T12:00:00Z", "from")).toBeNull();
      expect(parseAuditDateBound("2026-04-31T23:59:59-05:00", "to")).toBeNull();
      expect(parseAuditDateBound("2024-02-29T12:00:00Z", "from")?.toISOString()).toBe(
        "2024-02-29T12:00:00.000Z"
      );
      expect(parseAuditDateBound("2026-04-30T23:00:00-05:00", "to")?.toISOString()).toBe(
        "2026-05-01T04:00:00.000Z"
      );
    });

    it("GET /api/admin/audit applies inclusive UTC bounds, rejects invalid rollover dates, and neutralizes leading newlines in CSV", async () => {
      mockRequireApiRole.mockResolvedValueOnce({ user: SUPERADMIN });
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const okRes = await auditGet(
        new NextRequest("http://localhost/api/admin/audit?from=2026-12-02&to=2026-12-02")
      );
      expect(okRes.status).toBe(200);
      expect(mockQuery.mock.calls[0]?.[1]).toEqual([
        "2026-12-02T00:00:00.000Z",
        "2026-12-02T23:59:59.999Z",
        100,
      ]);

      mockRequireApiRole.mockResolvedValueOnce({ user: SUPERADMIN });
      const badRes = await auditGet(
        new NextRequest("http://localhost/api/admin/audit?to=2026-02-30")
      );
      expect(badRes.status).toBe(400);
      const badJson = (await badRes.json()) as { error: string };
      expect(badJson.error).toBe("Invalid to date");

      mockRequireApiRole.mockResolvedValueOnce({ user: SUPERADMIN });
      const badIsoRes = await auditGet(
        new NextRequest("http://localhost/api/admin/audit?to=2026-02-30T12:00:00Z")
      );
      expect(badIsoRes.status).toBe(400);
      const badIsoJson = (await badIsoRes.json()) as { error: string };
      expect(badIsoJson.error).toBe("Invalid to date");

      // CSV formula neutralization includes leading \n
      mockRequireApiRole.mockResolvedValueOnce({ user: SUPERADMIN });
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: "1",
            event_id: "evt-1",
            actor_id: SUPERADMIN.id,
            actor_role: "superadmin",
            actor_email: "admin@frateli.edu",
            portal_context: "admin",
            action: "course.updated",
            resource_type: "course",
            resource_id: COURSE_ID,
            reason: "\n=cmd|' /C calc'!A0",
            before_state: null,
            after_state: null,
            metadata: null,
            ip_address: "127.0.0.1",
            request_id: null,
            created_at: new Date("2026-12-02T12:00:00Z"),
          },
        ],
        rowCount: 1,
      });

      const csvRes = await auditGet(
        new NextRequest("http://localhost/api/admin/audit?format=csv")
      );
      expect(csvRes.status).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText).toContain(`"'\n=cmd|' /C calc'!A0"`);
    });

    it("AdminAuditPage passes inclusive UTC bounds to query", async () => {
      mockRequireRole.mockResolvedValueOnce(SUPERADMIN);
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      await AdminAuditPage({
        searchParams: Promise.resolve({ from: "2026-12-02", to: "2026-12-02" }),
      });

      expect(mockQuery.mock.calls[0]?.[1]).toEqual([
        "2026-12-02T00:00:00.000Z",
        "2026-12-02T23:59:59.999Z",
      ]);
    });
  });
});
