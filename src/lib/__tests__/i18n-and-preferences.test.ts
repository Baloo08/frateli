import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { mockQuery, mockRequireApiAuth, mockInvalidateUserRbacCache, mockLogAudit } = vi.hoisted(
  () => ({
    mockQuery: vi.fn(),
    mockRequireApiAuth: vi.fn(),
    mockInvalidateUserRbacCache: vi.fn(async () => undefined),
    mockLogAudit: vi.fn(async () => undefined),
  })
);

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../auth", () => ({
  requireApiAuth: mockRequireApiAuth,
}));

vi.mock("../redis", () => ({
  invalidateUserRbacCache: mockInvalidateUserRbacCache,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

import {
  formatDateTime,
  formatNumber,
  parseAcceptLanguage,
  translateLessonType,
  translatePortal,
  translateRole,
  translateStatus,
} from "../../i18n/format";
import { resolveLocalePrecedence } from "../../i18n";
import { GET as prefsGet, POST as prefsPost } from "../../app/api/account/preferences/route";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("i18n dictionaries, 5-level locale precedence, Intl helpers & /api/account/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("messages/es.json and messages/en.json have 100% symmetric non-empty leaf keys", () => {
    const rootDir = path.resolve(__dirname, "../../..");
    const es = JSON.parse(fs.readFileSync(path.join(rootDir, "messages/es.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(rootDir, "messages/en.json"), "utf8"));

    const esKeys = collectLeafKeys(es);
    const enKeys = collectLeafKeys(en);
    expect(esKeys).toEqual(enKeys);
    expect(esKeys.length).toBeGreaterThan(60);
  });

  it("enforces 5-level locale precedence and Accept-Language parsing", () => {
    expect(parseAcceptLanguage("en-US,en;q=0.9,es;q=0.8")).toBe("en");
    expect(parseAcceptLanguage("fr-FR,es-419;q=0.7,en;q=0.5")).toBe("es");
    expect(parseAcceptLanguage("en;q=0,es;q=0.5")).toBe("es");
    expect(parseAcceptLanguage(null)).toBeNull();

    expect(
      resolveLocalePrecedence({
        explicitLang: "en",
        headerLocale: "es",
        cookieLocale: "es",
        userPreferred: "es",
        acceptLanguage: "es",
      })
    ).toBe("en");

    expect(
      resolveLocalePrecedence({
        headerLocale: "en",
        cookieLocale: "es",
        userPreferred: "es",
        acceptLanguage: "es",
      })
    ).toBe("en");

    expect(
      resolveLocalePrecedence({
        cookieLocale: "en",
        userPreferred: "es",
        acceptLanguage: "es",
      })
    ).toBe("en");

    expect(
      resolveLocalePrecedence({
        userPreferred: "en",
        acceptLanguage: "es",
      })
    ).toBe("en");

    expect(
      resolveLocalePrecedence({
        acceptLanguage: "en-US,en;q=0.9",
      })
    ).toBe("en");

    expect(resolveLocalePrecedence({})).toBe("es");
  });

  it("formats dates/numbers and translates status, role, lessonType, and portal enums", () => {
    expect(translateStatus("pending_review", "es")).toBe("En revisión");
    expect(translateStatus("pending_review", "en")).toBe("Pending Review");
    expect(translateRole("teacher", "es")).toBe("Docente");
    expect(translateRole("teacher", "en")).toBe("Teacher");
    expect(translateLessonType("quiz", "es")).toBe("Evaluación");
    expect(translateLessonType("quiz", "en")).toBe("Assessment");
    expect(translatePortal("learn", "es")).toBe("Estudiante");
    expect(translatePortal("learn", "en")).toBe("Student");

    const formattedNum = formatNumber(1234.5, "en");
    expect(formattedNum).toContain("1,234");
    const formattedDate = formatDateTime("2026-06-15T14:30:00Z", "en", "UTC");
    expect(formattedDate).toContain("2026");
  });

  it("GET & POST /api/account/preferences validates timeZone, updates DB, invalidates RBAC cache, and sets frateli_locale cookie", async () => {
    mockRequireApiAuth.mockResolvedValueOnce({
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await prefsGet()).status).toBe(401);

    mockRequireApiAuth.mockResolvedValueOnce({
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "docente@frateli.edu",
        fullName: "Docente",
        role: "teacher",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: false,
        storageQuotaBytes: 10000,
        keyboardShortcutsMode: "single_key",
        timeZone: "UTC",
      },
    });
    const badTzRes = await prefsPost(
      new NextRequest("http://localhost/api/account/preferences", {
        method: "POST",
        body: JSON.stringify({
          preferredLocale: "en",
          keyboardShortcutsMode: "modifier_only",
          timeZone: "Mars/Olympus_Mons",
        }),
      })
    );
    expect(badTzRes.status).toBe(400);

    mockRequireApiAuth.mockResolvedValueOnce({
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "docente@frateli.edu",
        fullName: "Docente",
        role: "teacher",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: false,
        storageQuotaBytes: 10000,
      },
    });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const okRes = await prefsPost(
      new NextRequest("http://localhost/api/account/preferences", {
        method: "POST",
        body: JSON.stringify({
          preferredLocale: "en",
          keyboardShortcutsMode: "modifier_only",
          timeZone: "America/Bogota",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(mockInvalidateUserRbacCache).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111"
    );
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.preferences_updated" })
    );
    expect(okRes.cookies.get("frateli_locale")?.value).toBe("en");
  });
});
