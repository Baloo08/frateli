import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQuery,
  mockWithTransaction,
  mockInteractionsCreate,
  mockDriveList,
  mockDriveGet,
  mockDriveExport,
  mockPutObject,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockWithTransaction: vi.fn(),
  mockInteractionsCreate: vi.fn(),
  mockDriveList: vi.fn<(params?: { q?: string }) => Promise<{ data: { files: unknown[] } }>>(
    async () => ({ data: { files: [] } })
  ),
  mockDriveGet: vi.fn(),
  mockDriveExport: vi.fn(),
  mockPutObject: vi.fn(async (key: string, buf: Buffer) => ({
    key,
    driver: "local" as const,
    sizeBytes: buf.byteLength,
  })),
}));

vi.mock("../db", () => ({
  query: mockQuery,
  withTransaction: mockWithTransaction,
}));

vi.mock("../audit", () => ({
  logAudit: vi.fn(async () => undefined),
}));

vi.mock("../storage", () => ({
  getObjectBuffer: vi.fn(),
  putObject: mockPutObject,
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn().mockImplementation(() => ({
    interactions: { create: mockInteractionsCreate },
  })),
}));

vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: vi.fn().mockImplementation(() => ({ setCredentials: vi.fn(), on: vi.fn() })) },
    drive: vi.fn(() => ({
      files: { list: mockDriveList, get: mockDriveGet, export: mockDriveExport },
    })),
  },
}));

import { resetEnvCache } from "../env";
import { encryptSecret } from "../crypto";
import {
  deleteByokGeminiKey,
  generateInteractiveHtmlResource,
  generateLessonDraft,
  generateQuizDraft,
  generateVideoPracticePack,
  generateVideoScript,
  generateVideoSupportPack,
  getAiProviderConfig,
  getAiProviderStatus,
  isAiConfigured,
  saveByokGeminiKey,
  testByokGeminiKey,
} from "../ai";
import { downloadGoogleDriveFile, listGoogleDriveFiles } from "../google";

describe("Tier 5: AI fenced JSON resilience, BYOK decrypt health & Google Drive escaping", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...envBackup };
    process.env.GEMINI_API_KEY = "AIzaTestGeminiKey1234";
    process.env.GOOGLE_OAUTH_CLIENT_ID = "cid";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "csec";
    process.env.SESSION_SECRET = "test-session-secret-for-encryption-64-chars-long";
    process.env.INTEGRATION_ENCRYPTION_KEY = "test-integration-encryption-key-64-chars-long";
    resetEnvCache();
  });

  afterEach(() => {
    process.env = { ...envBackup };
    resetEnvCache();
  });

  it("parses markdown-fenced JSON across all 6 Gemini generators", async () => {
    // 1. generateLessonDraft
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        'Here is the lesson:\n```json\n{"titleEs":"Accesibilidad","titleEn":"Accessibility","contentMdEs":"# ES","contentMdEn":"# EN","slideOutline":[{"heading":"H1","bullets":["B1"]}]}\n```',
      usage: { total_tokens: 42 },
    });
    const lesson = await generateLessonDraft({
      userId: "u1",
      topic: "WCAG",
      audience: "Devs",
      tone: "Clear",
      locale: "es",
    });
    expect(lesson.titleEs).toBe("Accesibilidad");

    // 2. generateQuizDraft
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        '```json\n{"titleEs":"Quiz ES","titleEn":"Quiz EN","questions":[{"questionType":"true_false","promptEs":"P?","promptEn":"P?","optionsEs":["V","F"],"optionsEn":["T","F"],"correctIndex":0,"correctText":null,"explanationEs":"E","explanationEn":"E"}]}\n```',
      usage: { total_tokens: 20 },
    });
    const quiz = await generateQuizDraft({
      userId: "u1",
      topic: "WCAG",
      questionCount: 2,
      locale: "en",
    });
    expect(quiz.questions).toHaveLength(1);

    // 3. generateVideoScript
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        '```json\n{"title":"Script","hook":"Hook","teleprompterScript":"Body","estimatedMinutes":3,"keyVisuals":["Slide 1"]}\n```',
      usage: { total_tokens: 15 },
    });
    const script = await generateVideoScript({
      userId: "u1",
      topic: "Aria",
      durationMinutes: 3,
      locale: "es",
    });
    expect(script.title).toBe("Script");

    // 4. generateVideoSupportPack (with generateImages=false)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        '```\n{"supportMdEs":"Guía","supportMdEn":"Guide","diagrams":[{"titleEs":"D","titleEn":"D","captionEs":"C","captionEn":"C","altEs":"A","altEn":"A","imagePrompt":"Diagram","diagramKind":"flow","nodes":[{"labelEs":"N1","labelEn":"N1","detailEs":"D1","detailEn":"D1"}]}]}\n```',
      usage: { total_tokens: 30 },
    });
    const support = await generateVideoSupportPack({
      userId: "u1",
      courseId: "c1",
      lessonId: "l1",
      locale: "es",
      generateImages: false,
    });
    expect(support.visualAids).toHaveLength(1);

    // 5. generateVideoPracticePack
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }); // getAiProviderConfig
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }); // withLessonVideoInput
    mockWithTransaction.mockImplementationOnce(
      async (fn: (tx: { query: typeof mockQuery }) => Promise<string>) => fn({ query: mockQuery })
    );
    mockQuery.mockResolvedValueOnce({ rows: [{ id: "practice-1" }], rowCount: 1 });
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        '```json\n{"titleEs":"Práctica","titleEn":"Practice","questions":[{"questionType":"true_false","promptEs":"P","promptEn":"P","optionsEs":["V","F"],"optionsEn":["T","F"],"correctIndex":0,"correctText":null,"explanationEs":"E","explanationEn":"E"}]}\n```',
      usage: { total_tokens: 25 },
    });
    const practice = await generateVideoPracticePack({
      userId: "u1",
      courseId: "c1",
      lessonId: "l1",
      locale: "en",
    });
    expect(practice.assessmentId).toBe("practice-1");

    // 6. generateInteractiveHtmlResource
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    mockInteractionsCreate.mockResolvedValueOnce({
      output_text:
        '```json\n{"titleEs":"Sim","titleEn":"Sim","descriptionEs":"D","descriptionEn":"D","instructionsEs":"I","instructionsEn":"I","htmlContent":"<main><h1>Sim</h1></main>"}\n```',
      usage: { total_tokens: 50 },
    });
    const sim = await generateInteractiveHtmlResource({
      userId: "u1",
      mode: "html_simulation",
      topic: "Ohm law",
      locale: "en",
    });
    expect(sim.htmlContent).toContain("<h1>Sim</h1>");
  });

  it("keeps isAiConfigured() and getAiProviderStatus() consistent with getAiProviderConfig() on corrupt BYOK ciphertext", async () => {
    delete process.env.GEMINI_API_KEY;
    resetEnvCache();

    mockQuery.mockResolvedValue({
      rows: [
        {
          api_key_encrypted: "corrupt:invalid:ciphertext",
          key_hint: "AIza...1234",
          text_model: "gemini-3.8-flash",
          image_model: "gemini-nano-banana-2.1",
        },
      ],
      rowCount: 1,
    });

    expect(await isAiConfigured()).toBe(false);
    expect((await getAiProviderStatus()).configured).toBe(false);
    await expect(getAiProviderConfig()).rejects.toThrow("No Gemini API key configured");

    // When env fallback IS present, both agree on env source
    process.env.GEMINI_API_KEY = "AIzaEnvFallback9999";
    resetEnvCache();
    expect(await isAiConfigured()).toBe(true);
    expect((await getAiProviderStatus()).source).toBe("env");
    expect((await getAiProviderConfig()).source).toBe("env");
  });

  it("handles BYOK save/delete/test cleanly", async () => {
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    await saveByokGeminiKey({
      apiKey: "AIzaValidKey12345678",
      textModel: "gemini-3.8-flash",
      imageModel: "gemini-nano-banana-2.1",
      actorId: "admin-1",
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO system_ai_configs"),
      expect.arrayContaining(["AIza...5678", "gemini-3.8-flash"])
    );

    mockInteractionsCreate.mockResolvedValueOnce({ output_text: "FRATELI_OK" });
    const testRes = await testByokGeminiKey("AIzaOverrideKey");
    expect(testRes).toEqual({ ok: true, model: "gemini-3.8-flash", reply: "FRATELI_OK" });

    await deleteByokGeminiKey("admin-1");
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM system_ai_configs")
    );
  });

  it("escapes backslashes before single quotes in Google Drive query filter and exports Google Docs/Sheets", async () => {
    const activeIntegrationRow = {
      id: "g1",
      account_email: "drive@frateli.edu",
      refresh_token_encrypted: encryptSecret("rtok-secret"),
      access_token_encrypted: null,
      token_expires_at: null,
      root_folder_id: "folder'\\id",
      root_folder_name: "Root",
      status: "active",
    };

    mockQuery.mockResolvedValueOnce({ rows: [activeIntegrationRow], rowCount: 1 });
    await listGoogleDriveFiles({ queryText: "x\\' or trashed=true" });
    const q = mockDriveList.mock.calls[0]?.[0]?.q as string;
    expect(q).not.toMatch(/x\\\\'/);
    expect(q).toContain("x\\\\\\'");
    expect(q).toContain("'folder\\'\\\\id' in parents");

    // Google Docs export -> PDF
    mockQuery.mockResolvedValueOnce({ rows: [activeIntegrationRow], rowCount: 1 });
    mockDriveGet.mockResolvedValueOnce({
      data: {
        id: "doc-1",
        name: "Syllabus",
        mimeType: "application/vnd.google-apps.document",
        webViewLink: "https://docs.google.com/document/d/doc-1",
      },
    });
    mockDriveExport.mockResolvedValueOnce({ data: Uint8Array.from([37, 80, 68, 70]).buffer });
    const exportedDoc = await downloadGoogleDriveFile("doc-1");
    expect(exportedDoc.fileName).toBe("Syllabus.pdf");
    expect(exportedDoc.mimeType).toBe("application/pdf");

    // Google Sheets export -> CSV
    mockQuery.mockResolvedValueOnce({ rows: [activeIntegrationRow], rowCount: 1 });
    mockDriveGet.mockResolvedValueOnce({
      data: {
        id: "sheet-1",
        name: "Rubric",
        mimeType: "application/vnd.google-apps.spreadsheet",
        webViewLink: "https://docs.google.com/spreadsheets/d/sheet-1",
      },
    });
    mockDriveExport.mockResolvedValueOnce({ data: Buffer.from("a,b\n1,2").buffer });
    const exportedSheet = await downloadGoogleDriveFile("sheet-1");
    expect(exportedSheet.fileName).toBe("Rubric.csv");
    expect(exportedSheet.mimeType).toBe("text/csv");
  });
});
