import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQuery,
  mockQueueAdd,
  mockSendMail,
  mockLogAudit,
  redisQueueStore,
  redisCacheStore,
  mockQueueRedis,
  mockCacheRedis,
} = vi.hoisted(() => {
  const qStore = new Map<string, string>();
  const cStore = new Map<string, string>();

  const queueRedis = {
    get: vi.fn(async (key: string) => qStore.get(key) ?? null),
    set: vi.fn(async (key: string, val: string) => {
      qStore.set(key, val);
      return "OK";
    }),
  };

  const cacheRedis = {
    get: vi.fn(async (key: string) => cStore.get(key) ?? null),
    incr: vi.fn(async (key: string) => {
      const next = (Number(cStore.get(key) ?? "0") || 0) + 1;
      cStore.set(key, String(next));
      return next;
    }),
    decr: vi.fn(async (key: string) => {
      const next = (Number(cStore.get(key) ?? "0") || 0) - 1;
      cStore.set(key, String(next));
      return next;
    }),
    expire: vi.fn(async () => 1),
    set: vi.fn(async (key: string, val: string, ...args: unknown[]) => {
      if (args.includes("NX") && cStore.has(key)) {
        return null;
      }
      cStore.set(key, val);
      return "OK";
    }),
  };

  return {
    mockQuery: vi.fn(),
    mockQueueAdd: vi.fn(),
    mockSendMail: vi.fn(),
    mockLogAudit: vi.fn(async () => undefined),
    redisQueueStore: qStore,
    redisCacheStore: cStore,
    mockQueueRedis: queueRedis,
    mockCacheRedis: cacheRedis,
  };
});

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: mockSendMail,
    })),
  },
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../queues", () => ({
  getEmailQueue: () => ({
    add: mockQueueAdd,
  }),
}));

vi.mock("../redis", () => ({
  getQueueRedis: () => mockQueueRedis,
  getCacheRedis: () => mockCacheRedis,
}));

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

import { resetEnvCache } from "../env";
import { enqueueEmail, sendOutboxEmailNow, sweepEmailOutboxOnce } from "../email";

describe("Tier 5: Email live SMTP paths, daily quota accuracy, circuit breaker & transient retries", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    redisQueueStore.clear();
    redisCacheStore.clear();
    process.env = { ...envBackup };
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "campus@frateli.edu";
    process.env.SMTP_APP_PASSWORD = "abcd efgh ijkl mnop";
    process.env.SMTP_DAILY_LIMIT = "5";
    resetEnvCache();
  });

  afterEach(() => {
    process.env = { ...envBackup };
    resetEnvCache();
  });

  it("enqueueEmail inserts pending row, enqueues BullMQ job, and promotes status to queued", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "outbox-live-1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockQueueAdd.mockResolvedValueOnce({ id: "outbox-live-1" });

    const id = await enqueueEmail({
      recipientUserId: "u1",
      recipientEmail: "teacher@frateli.edu",
      templateKey: "invite_teacher",
      locale: "es",
      payload: { fullName: "Docente", inviteUrl: "https://campus.frateli.edu/invite/tok" },
    });

    expect(id).toBe("outbox-live-1");
    expect(mockQueueAdd).toHaveBeenCalledWith(
      "send-email",
      { outboxId: "outbox-live-1" },
      { jobId: "outbox-live-1" }
    );
    expect(String(mockQuery.mock.calls[1]?.[0])).toContain("SET status = 'queued'");
  });

  it("sendOutboxEmailNow sends via SMTP, logs 80% threshold alert once, and marks row sent", async () => {
    process.env.SMTP_DAILY_LIMIT = "2";
    resetEnvCache();

    // Pre-seed daily count to 1 so next increment reaches 2 (>= ceil(2*0.8)=2)
    const dayKey = new Date().toISOString().slice(0, 10);
    redisCacheStore.set(`rl:smtp:daily:${dayKey}`, "1");

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "outbox-2",
            recipient_email: "student@frateli.edu",
            template_key: "certificate_issued",
            locale: "en",
            payload_json: {
              fullName: "Student",
              courseTitle: "Course",
              verificationCode: "FRT-2026-ABCDEF23",
            },
            attempts: 0,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: "admin-1" }], rowCount: 1 }) // notifySuperadmins SELECT
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // INSERT notification
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE email_outbox SET status = 'sent'

    mockSendMail.mockResolvedValueOnce({ messageId: "<msg-123@frateli.edu>" });

    const res = await sendOutboxEmailNow("outbox-2");
    expect(res).toEqual({ ok: true, messageId: "<msg-123@frateli.edu>" });
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "email.daily_quota_warning" })
    );
    expect(
      mockQuery.mock.calls.some((c) => String(c[0]).includes("SET status = 'sent'"))
    ).toBe(true);
  });

  it("defers when SMTP_DAILY_LIMIT is reached WITHOUT inflating rl:smtp:daily past limit", async () => {
    process.env.SMTP_DAILY_LIMIT = "1";
    resetEnvCache();

    const dayKey = new Date().toISOString().slice(0, 10);
    const dailyKey = `rl:smtp:daily:${dayKey}`;

    const outboxRow = {
      id: "outbox-quota",
      recipient_email: "student@frateli.edu",
      template_key: "course_published",
      locale: "es",
      payload_json: { fullName: "A", courseTitle: "C" },
      attempts: 0,
    };

    // First send succeeds (count -> 1)
    mockQuery
      .mockResolvedValueOnce({ rows: [outboxRow], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: "admin-1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockSendMail.mockResolvedValueOnce({ messageId: "<m1>" });
    expect((await sendOutboxEmailNow("outbox-quota")).ok).toBe(true);
    expect(redisCacheStore.get(dailyKey)).toBe("1");

    // Subsequent deferred attempts must NOT inflate daily counter above 1
    for (const id of ["outbox-defer-1", "outbox-defer-2"]) {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ ...outboxRow, id }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      const res = await sendOutboxEmailNow(id);
      expect(res.deferred).toBe(true);
      expect(res.ok).toBe(false);
    }
    expect(redisCacheStore.get(dailyKey)).toBe("1");
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  it("opens 1h circuit breaker on 550 5.4.5 and short-circuits subsequent sends", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "outbox-550",
            recipient_email: "student@frateli.edu",
            template_key: "password_reset",
            locale: "es",
            payload_json: { fullName: "Stu", resetUrl: "https://campus.frateli.edu/r" },
            attempts: 0,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: "admin-1" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const err550 = Object.assign(new Error("550 5.4.5 Daily user sending limit exceeded"), {
      responseCode: 550,
    });
    mockSendMail.mockRejectedValueOnce(err550);

    const res = await sendOutboxEmailNow("outbox-550");
    expect(res.ok).toBe(false);
    expect(res.circuitOpen).toBe(true);
    expect(mockQueueRedis.set).toHaveBeenCalledWith("smtp:circuit:open", "1", "EX", 3600);
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "email.circuit_opened" })
    );

    // Subsequent send immediately short-circuits without DB or sendMail
    const shortRes = await sendOutboxEmailNow("outbox-after-550");
    expect(shortRes.circuitOpen).toBe(true);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  it("keeps transient SMTP errors (ECONNRESET / 421) in status='pending' for retry until attempts >= 5", async () => {
    // Attempt 1 (attempts = 0 -> nextAttempts = 1 < 5) => stays pending
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "outbox-transient",
            recipient_email: "student@frateli.edu",
            template_key: "quiz_graded",
            locale: "en",
            payload_json: { fullName: "Stu", assessmentTitle: "Q", finalScorePct: "90" },
            attempts: 0,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockSendMail.mockRejectedValueOnce(new Error("read ECONNRESET"));

    const res1 = await sendOutboxEmailNow("outbox-transient");
    expect(res1.ok).toBe(false);
    const upd1 = mockQuery.mock.calls[1];
    expect(String(upd1?.[0])).toContain("CASE WHEN $3 THEN 'failed' ELSE 'pending' END");
    expect(upd1?.[1]?.[2]).toBe(false); // not final failure

    // Attempt 5 (attempts = 4 -> nextAttempts = 5 >= 5) => marks failed
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "outbox-transient",
            recipient_email: "student@frateli.edu",
            template_key: "quiz_graded",
            locale: "en",
            payload_json: { fullName: "Stu", assessmentTitle: "Q", finalScorePct: "90" },
            attempts: 4,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockSendMail.mockRejectedValueOnce(Object.assign(new Error("421 Try again later"), { responseCode: 421 }));

    const res5 = await sendOutboxEmailNow("outbox-transient");
    expect(res5.ok).toBe(false);
    const upd5 = mockQuery.mock.calls[3];
    expect(upd5?.[1]?.[2]).toBe(true); // final failure after 5 attempts
  });

  it("sweepEmailOutboxOnce handles lock contention, open circuit, and queue-failure fallback", async () => {
    // Lock contention -> 0
    expect(
      await sweepEmailOutboxOnce({
        set: vi.fn(async () => null),
        get: vi.fn(async () => null),
      })
    ).toBe(0);

    // Open circuit -> 0
    expect(
      await sweepEmailOutboxOnce({
        set: vi.fn(async () => "OK"),
        get: vi.fn(async () => "1"),
      })
    ).toBe(0);

    // Queue failure -> falls back to sendOutboxEmailNow
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "outbox-fb" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "outbox-fb",
            recipient_email: "student@frateli.edu",
            template_key: "course_published",
            locale: "es",
            payload_json: { fullName: "S", courseTitle: "C" },
            attempts: 0,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockQueueAdd.mockRejectedValueOnce(new Error("Redis queue down"));
    mockSendMail.mockResolvedValueOnce({ messageId: "<fallback-1>" });

    const processed = await sweepEmailOutboxOnce({
      set: vi.fn(async () => "OK"),
      get: vi.fn(async () => null),
    });
    expect(processed).toBe(0);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });
});
