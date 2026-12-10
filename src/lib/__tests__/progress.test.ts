import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockQuery,
  mockIssueCertificateForEnrollment,
  mockRequireApiAuth,
  mockCanManageCourse,
  mockEnqueueEmail,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockIssueCertificateForEnrollment: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockCanManageCourse: vi.fn(),
  mockEnqueueEmail: vi.fn(async () => "outbox-1"),
  mockLogAudit: vi.fn(async () => undefined),
}));

vi.mock("../db", () => ({
  query: mockQuery,
  withTransaction: vi.fn(),
}));

vi.mock("../certificates", () => ({
  issueCertificateForEnrollment: mockIssueCertificateForEnrollment,
}));

vi.mock("../auth", () => ({
  requireApiAuth: mockRequireApiAuth,
}));

vi.mock("../permissions", () => ({
  canManageCourse: mockCanManageCourse,
  lessonBelongsToCourse: vi.fn(async () => true),
}));

vi.mock("../email", () => ({
  enqueueEmail: mockEnqueueEmail,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../env", () => ({
  getAppBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

import { recalculateEnrollmentAndMaybeIssueCertificate } from "../progress";
import { POST as assessmentsPost } from "../../app/api/teach/courses/[id]/assessments/route";

const ENROLLMENT_ID = "11111111-1111-4111-8111-111111111111";
const STUDENT_ID = "22222222-2222-4222-8222-222222222222";
const COURSE_ID = "33333333-3333-4333-8333-333333333333";
const TEACHER_ID = "44444444-4444-4444-8444-444444444444";
const SUBMISSION_ID = "55555555-5555-4555-8555-555555555555";

describe("Feature 9: recalculateEnrollmentAndMaybeIssueCertificate & grade_submission certification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. issues certificate when 100% lessons completed and course has 0 graded assessments (practice-only)", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: null,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "3", completed: "3" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "0" }], rowCount: 1 }) // graded assessments count = 0
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockIssueCertificateForEnrollment.mockResolvedValueOnce({
      id: "cert-1",
      verification_code: "FRATELI-CERT-1",
    });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res).toEqual({
      progressPct: 100,
      finalGradePct: 100,
      completedCourse: true,
      certificate: { id: "cert-1", verification_code: "FRATELI-CERT-1" },
    });
    const assessmentSql = String(mockQuery.mock.calls[2]?.[0]);
    expect(assessmentSql).toContain("assessment_type = 'graded'");
    expect(mockIssueCertificateForEnrollment).toHaveBeenCalledWith(ENROLLMENT_ID);
  });

  it("2. does NOT complete or issue certificate when graded assessment exists and final_grade_pct is null", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: null,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "2", completed: "2" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res?.completedCourse).toBe(false);
    expect(res?.finalGradePct).toBeNull();
    expect(res?.certificate).toBeNull();
    expect(mockIssueCertificateForEnrollment).not.toHaveBeenCalled();
  });

  it("3. does NOT issue certificate when final_grade_pct < passing_grade_pct", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: "65.00",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "2", completed: "2" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res?.completedCourse).toBe(false);
    expect(res?.finalGradePct).toBe(65);
    expect(mockIssueCertificateForEnrollment).not.toHaveBeenCalled();
  });

  it("4. completes course and issues certificate when 100% lessons + final_grade_pct >= passing_grade_pct", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: "85.00",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "4", completed: "4" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockIssueCertificateForEnrollment.mockResolvedValueOnce({
      id: "cert-2",
      verification_code: "FRATELI-CERT-2",
    });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res?.completedCourse).toBe(true);
    expect(res?.finalGradePct).toBe(85);
    expect(res?.certificate).toEqual({ id: "cert-2", verification_code: "FRATELI-CERT-2" });
    expect(mockIssueCertificateForEnrollment).toHaveBeenCalledWith(ENROLLMENT_ID);
  });

  it("5. does NOT issue certificate when lessons are incomplete (50%) even with 95% grade", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: "95.00",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "2", completed: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res?.progressPct).toBe(50);
    expect(res?.completedCourse).toBe(false);
    expect(mockIssueCertificateForEnrollment).not.toHaveBeenCalled();
  });

  it("6. treats 0 published lessons + 0 graded assessments as 100% progress and grade 100", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: null,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "0", completed: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockIssueCertificateForEnrollment.mockResolvedValueOnce({
      id: "cert-3",
      verification_code: "FRATELI-CERT-3",
    });

    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);

    expect(res?.progressPct).toBe(100);
    expect(res?.finalGradePct).toBe(100);
    expect(res?.completedCourse).toBe(true);
    expect(mockIssueCertificateForEnrollment).toHaveBeenCalledWith(ENROLLMENT_ID);
  });

  it("7. returns null when enrollment does not exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const res = await recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID);
    expect(res).toBeNull();
    expect(mockIssueCertificateForEnrollment).not.toHaveBeenCalled();
  });

  it("8. POST /api/teach/courses/[id]/assessments grade_submission triggers certificate issuance and returns { ok: true, certificate }", async () => {
    mockRequireApiAuth.mockResolvedValueOnce({
      user: {
        id: TEACHER_ID,
        email: "docente@frateli.edu",
        fullName: "Docente",
        role: "teacher",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: false,
        storageQuotaBytes: 100000,
      },
    });
    mockCanManageCourse.mockResolvedValueOnce(true);

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            student_id: STUDENT_ID,
            email: "estudiante@frateli.edu",
            full_name: "Estudiante Frateli",
            preferred_locale: "es",
            assessment_type: "graded",
            assessment_title_es: "Examen Final",
            assessment_title_en: "Final Exam",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ENROLLMENT_ID }], rowCount: 1 })
      // Calls inside real recalculateEnrollmentAndMaybeIssueCertificate(ENROLLMENT_ID):
      .mockResolvedValueOnce({
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            course_id: COURSE_ID,
            passing_grade_pct: "70.00",
            final_grade_pct: "92.00",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "2", completed: "2" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ count: "1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockIssueCertificateForEnrollment.mockResolvedValueOnce({
      id: "cert-99",
      verification_code: "FRATELI-99",
    });

    const res = await assessmentsPost(
      new NextRequest(`http://localhost/api/teach/courses/${COURSE_ID}/assessments`, {
        method: "POST",
        body: JSON.stringify({
          action: "grade_submission",
          submissionId: SUBMISSION_ID,
          manualScore: 92,
          finalScorePct: 92,
          passed: true,
          feedback: "Excelente análisis.",
        }),
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      certificate: { id: string; verification_code: string } | null;
    };
    expect(data.ok).toBe(true);
    expect(data.certificate).toEqual({ id: "cert-99", verification_code: "FRATELI-99" });
    expect(mockIssueCertificateForEnrollment).toHaveBeenCalledWith(ENROLLMENT_ID);
    expect(mockEnqueueEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: "quiz_graded",
        payload: expect.objectContaining({
          fullName: "Estudiante Frateli",
          finalScorePct: "92",
          feedback: "Excelente análisis.",
        }),
      })
    );
  });
});
