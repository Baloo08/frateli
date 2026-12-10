import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockQueueAdd, mockQueueRedisGet, mockCacheRedis, mockLogAudit } = vi.hoisted(
  () => ({
    mockQuery: vi.fn(),
    mockQueueAdd: vi.fn(),
    mockQueueRedisGet: vi.fn(),
    mockCacheRedis: {
      incr: vi.fn(async () => 1),
      expire: vi.fn(async () => 1),
      set: vi.fn(async () => "OK"),
    },
    mockLogAudit: vi.fn(async () => undefined),
  })
);

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../queues", () => ({
  getEmailQueue: () => ({
    add: mockQueueAdd,
  }),
}));

vi.mock("../redis", () => ({
  getQueueRedis: () => ({
    get: mockQueueRedisGet,
    set: vi.fn(async () => "OK"),
  }),
  getCacheRedis: () => mockCacheRedis,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

import { resetEnvCache } from "../env";
import {
  enqueueEmail,
  isSmtpConfigured,
  renderEmailTemplate,
  sendOutboxEmailNow,
  sweepEmailOutboxOnce,
  type EmailTemplateKey,
} from "../email";

const ALL_TEMPLATES: Array<{
  key: EmailTemplateKey;
  payload: Record<string, string>;
}> = [
  {
    key: "invite_teacher",
    payload: {
      fullName: "Ana Pérez",
      inviteUrl: "https://campus.frateli.edu/invite/abc",
      invitedByName: "Superadmin",
    },
  },
  {
    key: "account_suspended",
    payload: {
      fullName: "Carlos Ruiz",
      reason: "Revisión de seguridad",
    },
  },
  {
    key: "password_reset",
    payload: {
      fullName: "Laura Gómez",
      resetUrl: "https://campus.frateli.edu/reset/xyz",
    },
  },
  {
    key: "video_studio_enabled",
    payload: {
      fullName: "Carlos",
      reason: "Autorizado para módulo 1",
    },
  },
  {
    key: "video_studio_disabled",
    payload: {
      fullName: "Carlos",
      reason: "Fin de proyecto",
    },
  },
  {
    key: "video_studio_requested",
    payload: {
      teacherName: "Sofía Méndez",
      teacherEmail: "sofia@frateli.edu",
      justification: "Grabar cápsulas semanales de laboratorio",
    },
  },
  {
    key: "course_published",
    payload: {
      fullName: "Docente Demo",
      courseTitle: "Diseño Accesible WCAG",
      courseUrl: "https://campus.frateli.edu/learn/courses/1",
    },
  },
  {
    key: "course_rejected",
    payload: {
      fullName: "Docente Demo",
      courseTitle: "Diseño Accesible WCAG",
      reviewNotes: "Agregar subtítulos .vtt en el módulo 2",
      curriculumUrl: "https://campus.frateli.edu/teach/courses/1",
    },
  },
  {
    key: "quiz_graded",
    payload: {
      fullName: "Estudiante Demo",
      assessmentTitle: "Examen Final",
      finalScorePct: "95",
      passed: "true",
      feedback: "Excelente trabajo",
    },
  },
  {
    key: "certificate_issued",
    payload: {
      fullName: "Estudiante Demo",
      courseTitle: "Diseño Accesible WCAG",
      verificationCode: "FRT-2026-ABCDEF23",
    },
  },
];

describe("bilingual accessible email templates (all 10 templates ES & EN)", () => {
  it.each(ALL_TEMPLATES)(
    "renders $key in both ES and EN with role=presentation, html lang, subject, and text/plain",
    ({ key, payload }) => {
      for (const locale of ["es", "en"] as const) {
        const rendered = renderEmailTemplate(key, locale, payload);
        expect(rendered.subject.trim().length).toBeGreaterThan(3);
        expect(rendered.text.trim().length).toBeGreaterThan(3);
        expect(rendered.html).toContain(`<html lang="${locale}">`);
        expect(rendered.html).toContain('role="presentation"');
      }
    }
  );

  it("preserves smtp-test { subject, message } fallback on course_published", () => {
    const rendered = renderEmailTemplate("course_published", "es", {
      subject: "Prueba Google SMTP — Frateli Campus Virtual",
      message: "Configuración verificada correctamente.",
    });
    expect(rendered.subject).toBe("Prueba Google SMTP — Frateli Campus Virtual");
    expect(rendered.html).toContain("Configuración verificada correctamente.");
    expect(rendered.text).toContain("Configuración verificada correctamente.");
  });
});

describe("SMTP outbox suppression and sweeper loop prevention", () => {
  const prevSmtpUser = process.env.SMTP_USER;
  const prevSmtpPass = process.env.SMTP_APP_PASSWORD;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SMTP_USER;
    delete process.env.SMTP_APP_PASSWORD;
    resetEnvCache();
  });

  afterEach(() => {
    if (prevSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevSmtpUser;
    if (prevSmtpPass === undefined) delete process.env.SMTP_APP_PASSWORD;
    else process.env.SMTP_APP_PASSWORD = prevSmtpPass;
    resetEnvCache();
  });

  it("isSmtpConfigured reflects presence of both SMTP_USER and SMTP_APP_PASSWORD", () => {
    expect(isSmtpConfigured()).toBe(false);

    process.env.SMTP_USER = "campus@frateli.edu";
    resetEnvCache();
    expect(isSmtpConfigured()).toBe(false);

    process.env.SMTP_APP_PASSWORD = "app-password";
    resetEnvCache();
    expect(isSmtpConfigured()).toBe(true);
  });

  it("enqueueEmail marks rows suppressed and skips BullMQ queue when SMTP is unconfigured", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: "outbox-1" }], rowCount: 1 });

    const outboxId = await enqueueEmail({
      recipientEmail: "docente@frateli.edu",
      templateKey: "invite_teacher",
      locale: "es",
      payload: { fullName: "Docente", inviteUrl: "https://campus.frateli.edu/invite/1" },
    });

    expect(outboxId).toBe("outbox-1");
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const params = mockQuery.mock.calls[0]?.[1] as unknown[];
    expect(params[6]).toBe("suppressed");
    expect(params[7]).toBe("SMTP_USER or SMTP_APP_PASSWORD is not configured");
    expect(mockQueueAdd).not.toHaveBeenCalled();
  });

  it("sendOutboxEmailNow marks pending/queued rows suppressed and returns unconfigured: true", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await sendOutboxEmailNow("outbox-2");
    expect(res).toEqual({
      ok: false,
      error: "SMTP_USER or SMTP_APP_PASSWORD is not configured",
      unconfigured: true,
    });
    expect(String(mockQuery.mock.calls[0]?.[0])).toContain("SET status = 'suppressed'");
    expect(mockQuery.mock.calls[0]?.[1]).toEqual(["outbox-2"]);
  });

  it("sweepEmailOutboxOnce skips Redis/DB/queue immediately when SMTP is unconfigured", async () => {
    const redisConn = {
      set: vi.fn(async () => "OK"),
      get: vi.fn(async () => null),
    };

    const count = await sweepEmailOutboxOnce(redisConn);
    expect(count).toBe(0);
    expect(redisConn.set).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockQueueAdd).not.toHaveBeenCalled();
  });

  it("sweepEmailOutboxOnce acquires lock, checks circuit, enqueues due rows, and marks pending -> queued when SMTP is configured", async () => {
    process.env.SMTP_USER = "campus@frateli.edu";
    process.env.SMTP_APP_PASSWORD = "app-password";
    resetEnvCache();

    const redisConn = {
      set: vi.fn(async () => "OK"),
      get: vi.fn(async () => null),
    };
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "outbox-10" }, { id: "outbox-11" }], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockQueueAdd.mockResolvedValue({});

    const count = await sweepEmailOutboxOnce(redisConn);
    expect(count).toBe(2);
    expect(redisConn.set).toHaveBeenCalledWith(
      "lock:smtp:sweep",
      expect.any(String),
      "PX",
      55_000,
      "NX"
    );
    expect(redisConn.get).toHaveBeenCalledWith("smtp:circuit:open");
    expect(mockQueueAdd).toHaveBeenCalledTimes(2);
    expect(String(mockQuery.mock.calls[1]?.[0])).toContain("SET status = 'queued'");
  });
});
