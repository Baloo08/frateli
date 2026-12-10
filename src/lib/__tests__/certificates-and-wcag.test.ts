import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

const {
  mockQuery,
  mockPutObject,
  mockDeleteObject,
  mockEnqueueEmail,
  mockGetCurrentUser,
  mockGetLocale,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockPutObject: vi.fn<
    (
      key: string,
      body: Uint8Array,
      contentType?: string
    ) => Promise<{ key: string; driver: "local"; sizeBytes: number }>
  >(async (key, body) => ({
    key,
    driver: "local" as const,
    sizeBytes: body.byteLength,
  })),
  mockDeleteObject: vi.fn(async () => undefined),
  mockEnqueueEmail: vi.fn(async () => "outbox-cert-1"),
  mockGetCurrentUser: vi.fn(),
  mockGetLocale: vi.fn(async (pref?: "es" | "en" | null) => pref ?? "es"),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../storage", () => ({
  putObject: mockPutObject,
  deleteObject: mockDeleteObject,
  getActiveStorageDriver: vi.fn(() => "local"),
  getSignedReadUrl: vi.fn(async (k: string) => `/api/media/${k}`),
}));

vi.mock("../email", () => ({
  enqueueEmail: mockEnqueueEmail,
}));

vi.mock("../auth", () => ({
  getCurrentUser: mockGetCurrentUser,
  requireUser: vi.fn(),
  requireRole: vi.fn(),
}));

vi.mock("../../i18n", async () => {
  const format = await import("../../i18n/format");
  return {
    ...format,
    getLocale: mockGetLocale,
  };
});

import { issueCertificateForEnrollment, toWinAnsiSafeText } from "../certificates";
import { generateMetadata as layoutMetadata } from "../../app/layout";
import { generateMetadata as catalogMetadata } from "../../app/catalog/page";
import { generateMetadata as studentCourseMetadata } from "../../app/learn/courses/[id]/page";
import { generateMetadata as adminResourcesMetadata } from "../../app/admin/resources/page";
import { generateMetadata as verifyMetadata } from "../../app/verify/[code]/page";

function hexRelativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = parseInt(clean.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = hexRelativeLuminance(hexA);
  const lb = hexRelativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("Tier 5: Certificates UTF-8 + /Lang + concurrency, WCAG 1.4.11 CSS, Metadata locale & Docker backup rubric", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("toWinAnsiSafeText transliterates non-WinAnsi Unicode while preserving Spanish accents", () => {
    expect(toWinAnsiSafeText("Łukasz Kowalski — Nguyễn")).toBe("Lukasz Kowalski — Nguyen");
    expect(toWinAnsiSafeText("CERTIFICADO DE FINALIZACIÓN — María José")).toBe(
      "CERTIFICADO DE FINALIZACIÓN — María José"
    );
  });

  it("issueCertificateForEnrollment handles non-WinAnsi names, sets /Lang in PDF catalog, and cleans up orphan PDF on 23505 conflict", async () => {
    const infoRow = {
      enrollment_id: "enr-1",
      student_id: "stu-1",
      student_name: "Łukasz Kowalski — Nguyễn",
      student_email: "lukasz@frateli.edu",
      preferred_locale: "en" as const,
      course_id: "course-1",
      course_title_es: "Diseño Web",
      course_title_en: "Web Design → WCAG",
      passing_grade_pct: "70.00",
      final_grade_pct: "95.00",
      progress_pct: "100.00",
    };

    let capturedPdfBytes: Uint8Array | null = null;
    mockPutObject.mockImplementationOnce(async (_key: string, body: Uint8Array) => {
      capturedPdfBytes = body;
      return { key: _key, driver: "local" as const, sizeBytes: body.byteLength };
    });

    // 1. Happy path with Unicode student & course title -> generates PDF with /Lang = en-US
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // existing cert check
      .mockResolvedValueOnce({ rows: [infoRow], rowCount: 1 }) // info query
      .mockResolvedValueOnce({ rows: [{ full_name: "Prof. Žižek" }], rowCount: 1 }) // teacher
      .mockResolvedValueOnce({
        rows: [{ id: "cert-new", verification_code: "FRT-2026-ABCD1234" }],
        rowCount: 1,
      });

    const issued = await issueCertificateForEnrollment("enr-1");
    expect(issued.id).toBe("cert-new");
    expect(capturedPdfBytes).not.toBeNull();

    const loaded = await PDFDocument.load(capturedPdfBytes!);
    const langObj = loaded.catalog.get(loaded.context.obj("Lang"));
    expect(String(langObj)).toContain("en-US");

    // 2. Concurrent conflict (ON CONFLICT DO NOTHING returns 0 rows) -> deletes orphan PDF and returns winner without duplicate email
    mockEnqueueEmail.mockClear();
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [infoRow], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ full_name: "Prof" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // ON CONFLICT DO NOTHING -> empty RETURNING
      .mockResolvedValueOnce({
        rows: [{ id: "cert-winner", verification_code: "FRT-2026-WINN1234" }],
        rowCount: 1,
      });

    const winner = await issueCertificateForEnrollment("enr-1");
    expect(winner).toEqual({ id: "cert-winner", verification_code: "FRT-2026-WINN1234" });
    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockEnqueueEmail).not.toHaveBeenCalled();
  });

  it("globals.css defines .muted and secondary .btn border passes WCAG 1.4.11 >= 3:1 in light and Studio dark themes", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(/\.muted\b/);
    expect(css).not.toMatch(/\.btn\s*\{[^}]*border:\s*1px\s+solid\s+var\(--border-subtle\)/);
    expect(css).toMatch(/\.btn\s*\{[^}]*border:\s*1px\s+solid\s+var\(--border-strong\)/);

    const lightBlock = css.slice(0, css.indexOf('[data-theme="studio"]'));
    const darkBlock = css.slice(css.indexOf('[data-theme="studio"]'));
    const lightBorder = lightBlock.match(/--border-strong:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    const darkBorder = darkBlock.match(/--border-strong:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    expect(lightBorder).toBeTruthy();
    expect(darkBorder).toBeTruthy();
    expect(contrastRatio(lightBorder!, "#FFFFFF")).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(darkBorder!, "#111827")).toBeGreaterThanOrEqual(3);
  });

  it("generateMetadata() passes user.preferredLocale to getLocale across layout, catalog, student course, admin resources & verify", async () => {
    mockGetCurrentUser.mockResolvedValue({ preferredLocale: "en" });

    const mLayout = await layoutMetadata();
    const mCatalog = await catalogMetadata();
    const mLearn = await studentCourseMetadata();
    const mResources = await adminResourcesMetadata();
    const mVerify = await verifyMetadata();

    expect(mockGetLocale).toHaveBeenCalledTimes(5);
    for (const call of mockGetLocale.mock.calls) {
      expect(call[0]).toBe("en");
    }
    expect(mLayout.description).toContain("WCAG 2.1 AA accessible bilingual");
    expect(mCatalog.title).toBe("Catalog");
    expect(mLearn.title).toBe("My Learning");
    expect(mResources.title).toBe("Resources, Google & AI");
    expect(mVerify.title).toBe("Certificate Verification");
  });

  it("AdminCoursesClient provides non-empty slug fallback when titleEs has only non-ASCII punctuation", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/AdminCoursesClient.tsx"),
      "utf8"
    );
    expect(src).toContain("slugify(titleEs)");
    expect(src).toContain("slugify(titleEn)");
    expect(src).toMatch(/curso-\$\{Date\.now\(\)\.toString\(36\)\}/);
  });

  it("Dockerfile defines AS backup before final AS web, scripts/pg-backup.sh exists, and .env.example documents backup vars", () => {
    const root = process.cwd();
    const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
    const backupIdx = dockerfile.indexOf("AS backup");
    const webIdx = dockerfile.indexOf("AS web");
    expect(backupIdx).toBeGreaterThan(-1);
    expect(webIdx).toBeGreaterThan(backupIdx);
    expect(dockerfile).toContain("pg-backup.sh");

    const pgBackup = fs.readFileSync(path.join(root, "scripts/pg-backup.sh"), "utf8");
    expect(pgBackup).toContain("pg_dump");
    expect(pgBackup).toContain("R2_BACKUP_BUCKET");
    expect(pgBackup).toContain("DATABASE_URL_READONLY");

    const envExample = fs.readFileSync(path.join(root, ".env.example"), "utf8");
    expect(envExample).toContain("DATABASE_URL_READONLY");
    expect(envExample).toContain("R2_BACKUP_BUCKET");
  });
});
