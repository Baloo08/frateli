import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { E2EClient, assertServerReachable, isOfflineMode } from "./helpers/client";
import {
  auditAccessibility,
  extractQuestionIdsFromCourseHtml,
  findByTag,
  findSandboxedIframes,
  getText,
  parseHtml,
} from "./helpers/dom";
import { ADVERSARIAL_XSS_SIM_HTML, SEEDED_USERS, createRunId } from "./helpers/fixtures";

const PROJECT_ROOT = path.resolve(__dirname, "../..");

describe("Tier 2 — Offline Boundary & Reflow Checks [offline]", () => {
  it("Feature 15 [offline]: 320px reflow and WCAG 2.1 AA contrast tokens are enforced in globals.css", () => {
    const css = fs.readFileSync(path.join(PROJECT_ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("box-sizing: border-box");
    expect(css).toContain("max-inline-size: 100%");
    expect(css).toContain("flex-wrap: wrap");
    // Ensure academic light & studio dark verified high-contrast tokens are intact
    expect(css).toContain("#0F172A");
    expect(css).toContain("#1D4ED8");
    expect(css).toContain("#F8FAFC");
    expect(css).toContain("#0B1120");
    // Ensure no rigid fixed width > 320px on body/main container
    expect(css).not.toMatch(/body\s*\{[^}]*min-width:\s*(?:[4-9]\d{2}|[1-9]\d{3})px/i);
  });
});

const describeLive = isOfflineMode() ? describe.skip : describe;

describeLive("Tier 2 — Security, RBAC & Validation Boundaries", () => {
  beforeAll(async () => {
    await assertServerReachable();
  });

  it("Unauthenticated requests to protected portals and APIs are rejected", async () => {
    const anon = new E2EClient();

    for (const pagePath of ["/admin", "/admin/teachers", "/teach", "/learn", "/studio"]) {
      const res = await anon.request(pagePath, { followRedirects: false });
      expect([302, 303, 307, 401, 403], `GET ${pagePath}`).toContain(res.status);
      if (res.status >= 300 && res.status < 400) {
        expect(res.headers.get("location")).toMatch(/login|auth\/login/);
      }
    }

    for (const apiPath of [
      "/api/admin/teachers",
      "/api/admin/courses",
      "/api/admin/studio-access",
      "/api/admin/ai-settings",
      "/api/studio/projects",
      "/api/resources/interactive",
    ]) {
      const res = await anon.getJson(apiPath);
      expect([401, 403], `GET ${apiPath}`).toContain(res.status);
    }

    expect((await anon.postJson("/api/learn/enroll", { courseId: "00000000-0000-0000-0000-000000000000" })).status).toBe(401);
    expect([401, 403]).toContain((await anon.postJson("/api/teach/studio-request", { justification: "Need studio access please" })).status);
  });

  it("Student cannot access /admin, /teach, /studio or privileged APIs", async () => {
    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);

    for (const portal of ["/admin", "/admin/resources", "/teach", "/studio"]) {
      const res = await student.getHtml(portal);
      expect(res.status === 403 || !/\/admin|\/teach|\/studio/.test(res.url), `GET ${portal}`).toBe(true);
      if (res.status === 403) {
        expect(
          auditAccessibility(res.text).h1Count >= 1 ||
            (/\\?"h1\\?"/.test(res.text) && res.text.includes("403"))
        ).toBe(true);
      }
    }

    expect((await student.getJson("/api/admin/teachers")).status).toBe(403);
    expect((await student.getJson("/api/admin/courses")).status).toBe(403);
    expect((await student.getJson("/api/admin/studio-access")).status).toBe(403);
    expect((await student.getJson("/api/studio/projects")).status).toBe(403);
    expect((await student.postJson("/api/teach/studio-request", { justification: "Student escalation attempt" })).status).toBe(403);
    expect(
      (
        await student.postJson("/api/resources/interactive", {
          titleEs: "X",
          titleEn: "X",
          resourceKind: "simulation",
          htmlContent: "<p>hi</p>",
        })
      ).status
    ).toBe(403);
    expect(
      (
        await student.postJson("/api/ai/generate", {
          mode: "html_simulation",
          topic: "Escalation",
        })
      ).status
    ).toBe(403);
  });

  it("Teacher with video_editor_enabled=false is denied /studio and /admin", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("tguard");
    const email = `teacher-nostudio-${runId}@frateli.edu`;
    const pass = "TeacherPass2026!";

    const createRes = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Docente Sin Estudio ${runId}`,
      email,
      preferredLocale: "es",
      tempPassword: pass,
    });
    expect(createRes.status).toBe(201);

    const teacher = new E2EClient();
    expect((await teacher.login(email, pass)).status).toBe(200);

    // Denied /admin
    const adminPage = await teacher.getHtml("/admin");
    expect(adminPage.status === 403 || !adminPage.url.includes("/admin")).toBe(true);
    if (adminPage.status === 403) {
      expect(
        auditAccessibility(adminPage.text).h1Count >= 1 ||
          (/\\?"h1\\?"/.test(adminPage.text) && adminPage.text.includes("403"))
      ).toBe(true);
    }
    expect((await teacher.getJson("/api/admin/teachers")).status).toBe(403);

    // Denied /studio (either 403 orientation page or redirect back to /teach, and API 403)
    const studioPage = await teacher.getHtml("/studio");
    const studioDenied = studioPage.status === 403 || !studioPage.url.includes("/studio");
    expect(studioDenied).toBe(true);
    if (studioPage.status === 403) {
      expect(
        auditAccessibility(studioPage.text).h1Count >= 1 ||
          (/\\?"h1\\?"/.test(studioPage.text) && studioPage.text.includes("403"))
      ).toBe(true);
    }
    expect((await teacher.getJson("/api/studio/projects")).status).toBe(403);
  });

  it("Suspended, unactivated invited, and uninvited users are blocked", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("block");

    // 1. Invited (unactivated) teacher cannot log in before invite acceptance
    const invitedEmail = `invited-${runId}@frateli.edu`;
    const invRes = await admin.postJson<{ inviteUrl: string }>("/api/admin/teachers", {
      fullName: `Invited Teacher ${runId}`,
      email: invitedEmail,
      preferredLocale: "es",
    });
    expect(invRes.status).toBe(201);

    const invitedClient = new E2EClient();
    const invLogin = await invitedClient.login(invitedEmail, "SomeRandomPassword123!");
    expect([401, 403]).toContain(invLogin.status);

    // 2. Active teacher suspended -> existing session immediately blocked + re-login fails
    const suspEmail = `susp-${runId}@frateli.edu`;
    const suspPass = "SuspendTest2026!";
    const activeRes = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Active Then Suspended ${runId}`,
      email: suspEmail,
      preferredLocale: "en",
      tempPassword: suspPass,
    });
    expect(activeRes.status).toBe(201);
    const teacherId = activeRes.json?.teacherId as string;

    const suspClient = new E2EClient();
    expect((await suspClient.login(suspEmail, suspPass)).status).toBe(200);
    expect((await suspClient.getHtml("/teach")).status).toBe(200);

    const suspendAction = await admin.patchJson("/api/admin/teachers", {
      teacherId,
      status: "suspended",
      reason: "Automated E2E suspension boundary check",
    });
    expect(suspendAction.status).toBe(200);

    // Existing cookie must now be rejected
    const afterSuspendPage = await suspClient.getHtml("/teach");
    expect(afterSuspendPage.url).not.toContain("/teach");
    expect([401, 403]).toContain((await suspClient.postJson("/api/teach/studio-request", { justification: "After suspension" })).status);

    // Re-login must fail
    const relogin = await new E2EClient().login(suspEmail, suspPass);
    expect([401, 403]).toContain(relogin.status);

    // 3. Uninvited email fails login
    const uninvited = await new E2EClient().login(`unknown-${runId}@example.invalid`, "AnyPassword123!");
    expect([401, 403]).toContain(uninvited.status);

    // 4. Invalid invite token fails cleanly
    const badInvite = await new E2EClient().postJson("/api/auth/accept-invite", {
      token: "invalid-token-0000000000000000",
      password: "NewPassword2026!",
    });
    expect([400, 404]).toContain(badInvite.status);
  });

  it("Open-redirect returnTo payloads are sanitized and never redirect externally", async () => {
    const anon = new E2EClient();
    for (const evil of ["https://evil.com", "//evil.com", "javascript:alert(1)"]) {
      const res = await anon.request(`/auth/login?returnTo=${encodeURIComponent(evil)}`, {
        followRedirects: false,
      });
      const loc = res.headers.get("location") || "";
      expect(loc).not.toContain("evil.com");
      expect(loc).not.toContain("javascript:");
    }
  });

  it("HTML simulation XSS probe is confined to <iframe sandbox='allow-scripts' srcDoc> without allow-same-origin", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("xss");
    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-xss-${runId}`,
      titleEs: `Curso XSS ${runId}`,
      titleEn: `XSS Isolation ${runId}`,
      descriptionEs: "Prueba aislamiento iframe.",
      descriptionEn: "Iframe isolation test.",
      publishNow: true,
    });
    const courseId = cRes.json?.courseId as string;

    const mRes = await admin.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "M", titleEn: "M" }
    );
    const lRes = await admin.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: mRes.json?.moduleId,
        lessonType: "article",
        titleEs: "L",
        titleEn: "L",
      }
    );
    const lessonId = lRes.json?.lessonId as string;

    const simRes = await admin.postJson("/api/resources/interactive", {
      titleEs: "Probe XSS",
      titleEn: "XSS Probe",
      resourceKind: "simulation",
      htmlContent: ADVERSARIAL_XSS_SIM_HTML,
      courseId,
      lessonId,
    });
    expect(simRes.status).toBe(201);

    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    await student.postJson("/api/learn/enroll", { courseId });

    const page = await student.getHtml(`/learn/courses/${courseId}?lessonId=${lessonId}`);
    expect(page.status).toBe(200);

    const iframes = findSandboxedIframes(page.text);
    expect(iframes.length).toBeGreaterThanOrEqual(1);
    for (const f of iframes) {
      expect(f.sandbox).toContain("allow-scripts");
      expect(f.sandbox).not.toContain("allow-same-origin");
      expect(f.sandbox).not.toContain("allow-top-navigation");
      expect(f.cspMetaContent).toContain("default-src 'none'");
    }

    // Invalid interactive resource payload returns 400
    const invalidSim = await admin.postJson("/api/resources/interactive", {
      titleEs: "Bad",
      titleEn: "Bad",
      resourceKind: "executable",
      htmlContent: "",
    });
    expect(invalidSim.status).toBe(400);
  });

  it("Quiz answer and explanation do NOT leak before submission and max_attempts is enforced", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("noleak");
    const secretAnswer = `SECRET_ANS_${runId}`;
    const secretExplanation = `SECRET_EXPLAIN_${runId}`;

    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-noleak-${runId}`,
      titleEs: `Curso NoLeak ${runId}`,
      titleEn: `NoLeak Course ${runId}`,
      descriptionEs: "Prueba no fuga de respuestas.",
      descriptionEn: "Quiz answer non-leakage test.",
      publishNow: true,
    });
    const courseId = cRes.json?.courseId as string;

    const mRes = await admin.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "M", titleEn: "M" }
    );
    const lRes = await admin.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: mRes.json?.moduleId,
        lessonType: "quiz",
        titleEs: "Quiz Lesson",
        titleEn: "Quiz Lesson",
      }
    );

    const assRes = await admin.postJson<{ assessmentId: string }>(
      `/api/teach/courses/${courseId}/assessments`,
      {
        action: "create_assessment",
        assessmentType: "graded",
        lessonId: lRes.json?.lessonId,
        titleEs: "Quiz Secreto",
        titleEn: "Secret Quiz",
        passingScorePct: 80,
        questions: [
          {
            questionType: "single_choice",
            promptEs: "¿Cuál es la clave?",
            promptEn: "What is the key?",
            optionsEs: ["Distractor A", secretAnswer],
            optionsEn: ["Distractor A", secretAnswer],
            correctAnswer: secretAnswer,
            explanationEs: secretExplanation,
            explanationEn: secretExplanation,
            points: 5,
          },
        ],
      }
    );
    expect(assRes.status).toBe(201);
    const assessmentId = assRes.json?.assessmentId as string;

    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    await student.postJson("/api/learn/enroll", { courseId });

    const preSubmitHtml = await student.getHtml(`/learn/courses/${courseId}`);
    expect(preSubmitHtml.status).toBe(200);
    // Explanation must NEVER appear pre-submit; and correct_answer_json flag/marker must not leak
    expect(preSubmitHtml.text).not.toContain(secretExplanation);
    expect(preSubmitHtml.text).not.toContain("correct_answer_json");

    const qIds = extractQuestionIdsFromCourseHtml(preSubmitHtml.text);
    expect(qIds.length).toBeGreaterThanOrEqual(1);

    // Exhaust 3 max attempts with wrong answer, 4th must fail with 400
    for (let attempt = 1; attempt <= 3; attempt++) {
      const sub = await student.postJson(`/api/learn/assessments/${assessmentId}/submit`, {
        answers: { [qIds[0]]: "Distractor A" },
      });
      expect(sub.status).toBe(200);
    }
    const fourthAttempt = await student.postJson(`/api/learn/assessments/${assessmentId}/submit`, {
      answers: { [qIds[0]]: secretAnswer },
    });
    expect([400, 403]).toContain(fourthAttempt.status);
  });

  it("Validation boundaries: short reasons, invalid locale, draft enroll, Auth0 callback error, unknown cert", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    // 1. Short studio-access reason (< 10 chars) -> 400
    const badStudioToggle = await admin.postJson("/api/admin/studio-access", {
      teacherId: "00000000-0000-0000-0000-000000000000",
      enabled: true,
      reason: "short",
    });
    expect(badStudioToggle.status).toBe(400);

    // 2. Invalid locale -> 400
    expect((await admin.postJson("/api/locale", { locale: "fr" })).status).toBe(400);

    // 3. Draft course hidden from public catalog & enrollment rejected
    const runId = createRunId("draft");
    const draftRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-draft-${runId}`,
      titleEs: `Borrador ${runId}`,
      titleEn: `Draft ${runId}`,
      descriptionEs: "Curso no publicado.",
      descriptionEn: "Unpublished course.",
      publishNow: false,
    });
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.json?.courseId as string;

    const catHtml = await new E2EClient().getHtml("/catalog");
    expect(catHtml.text).not.toContain(`Draft ${runId}`);

    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    expect((await student.postJson("/api/learn/enroll", { courseId: draftId })).status).toBe(404);

    // 4. Invalid Auth0 callback state/code must not 500
    const cbRes = await new E2EClient().request("/auth/callback?error=access_denied&state=tampered", {
      followRedirects: false,
    });
    expect(cbRes.status).not.toBe(500);

    // 5. Unknown certificate shows accessible alert without leaking stack traces
    const verifyUnknown = await new E2EClient().getHtml("/verify/FRT-9999-NOTFOUND");
    expect(verifyUnknown.status).toBe(200);
    const alerts = findByTag(parseHtml(verifyUnknown.text), "div").filter(
      (el) => el.attribs?.role === "alert"
    );
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(getText(alerts[0]).length).toBeGreaterThan(0);
  });
});
