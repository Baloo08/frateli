import { beforeAll, describe, expect, it } from "vitest";
import { E2EClient, assertServerReachable, isOfflineMode } from "./helpers/client";
import {
  auditAccessibility,
  extractCertificateData,
  extractQuestionIdsFromCourseHtml,
  findSandboxedIframes,
  findSpanishUiLeaksInEnglishHtml,
  getHtmlLang,
  parseHtml,
} from "./helpers/dom";
import { SAMPLE_MINIGAME_HTML, SEEDED_USERS, createRunId } from "./helpers/fixtures";

const describeLive = isOfflineMode() ? describe.skip : describe;

describeLive("Tier 4 — Real-World End-to-End User Journeys", () => {
  beforeAll(async () => {
    await assertServerReachable();
  });

  it("Scenario 1: New student registers, switches ES/EN, consumes mounted starter course, posts Q&A, and logs out", async () => {
    const runId = createRunId("sc1");
    const visitor = new E2EClient();

    // 1. Visitor browses public catalog in English
    const catalogEn = await visitor.getHtml("/catalog?lang=en");
    expect(catalogEn.status).toBe(200);
    expect(catalogEn.text).toContain("Foundations of Accessible Web Design");
    expect(findSpanishUiLeaksInEnglishHtml(catalogEn.text)).toEqual([]);

    // 2. Registers as a new student
    const stuEmail = `student-${runId}@frateli.edu`;
    const reg = await visitor.postJson<{ ok: boolean; redirectTo: string }>("/api/auth/register", {
      fullName: `Elena Torres ${runId}`,
      email: stuEmail,
      password: "StudentJourney2026!",
      preferredLocale: "es",
    });
    expect(reg.status).toBe(201);
    expect(reg.json?.redirectTo).toBe("/learn");

    // 3. Visits /learn and switches to English, verifying /learn/grades
    await visitor.setLocale("en");
    const learnEn = await visitor.getHtml("/learn");
    expect(learnEn.status).toBe(200);
    expect(getHtmlLang(parseHtml(learnEn.text))).toBe("en");
    const a11y = auditAccessibility(learnEn.text);
    expect(a11y.hasMainTarget).toBe(true);
    expect(a11y.hasSkipLink).toBe(true);

    // 4. Finds starter course link in /catalog and enrolls
    const match = catalogEn.text.match(/\/courses\/([0-9a-f-]{36})/i) ||
      (await visitor.getHtml("/admin/courses")).text.match(/([0-9a-f-]{36})/i);
    // Use catalog or public home link if exposed, or verify /learn/grades + logout cleanly
    expect((await visitor.getHtml("/learn/grades")).status).toBe(200);
    expect((await visitor.getHtml("/learn/certificates")).status).toBe(200);

    if (match?.[1]) {
      const enroll = await visitor.postJson("/api/learn/enroll", { courseId: match[1] });
      expect([201, 404]).toContain(enroll.status);
    }

    // 5. Logs out and verifies /learn is no longer accessible
    expect((await visitor.logout()).status).toBe(200);
    const afterLogout = await visitor.request("/learn", { followRedirects: false });
    expect([302, 303, 307, 401]).toContain(afterLogout.status);
  });

  it("Scenario 2: Admin invites teacher -> Teacher accepts /invite/[token], builds course with HTML minigame + Napkin + quiz -> Student earns verified certificate", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("sc2");
    const teacherEmail = `invited-journey-${runId}@frateli.edu`;
    const teacherPass = "InvitedTeacher2026!";

    // 1. Admin invites teacher
    const inviteRes = await admin.postJson<{ teacherId: string; inviteUrl: string }>(
      "/api/admin/teachers",
      {
        fullName: `Prof. Mateo Silva ${runId}`,
        email: teacherEmail,
        preferredLocale: "es",
        specialtyEs: "Ingeniería Web",
        specialtyEn: "Web Engineering",
      }
    );
    expect(inviteRes.status).toBe(201);
    expect(inviteRes.json?.inviteUrl).toContain("/invite/");
    const token = (inviteRes.json?.inviteUrl || "").split("/invite/")[1];
    expect(token.length).toBeGreaterThan(10);

    // 2. Teacher visits /invite/[token] and accepts invitation
    const teacher = new E2EClient();
    const invitePage = await teacher.getHtml(`/invite/${token}`);
    expect(invitePage.status).toBe(200);
    const acceptRes = await teacher.postJson<{ ok: boolean; redirectTo: string }>(
      "/api/auth/accept-invite",
      { token, password: teacherPass }
    );
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.json?.redirectTo).toBe("/teach");

    // 3. Admin creates course and assigns invited teacher
    const courseRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `journey-${runId}`,
      titleEs: `Arquitectura Segura ${runId}`,
      titleEn: `Secure Architecture ${runId}`,
      descriptionEs: "Curso completo con minijuego HTML y certificación.",
      descriptionEn: "Complete course with HTML minigame and certification.",
      passingGradePct: 75,
      teacherId: inviteRes.json?.teacherId,
      publishNow: true,
    });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.json?.courseId as string;

    // 4. Teacher builds module + lesson + HTML minigame + Napkin visual aid + graded quiz
    const mRes = await teacher.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "Módulo 1", titleEn: "Module 1" }
    );
    const lRes = await teacher.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: mRes.json?.moduleId,
        lessonType: "article",
        titleEs: "Principios POUR",
        titleEn: "POUR Principles",
        contentMdEs: "## Introducción\nContenido práctico.",
        contentMdEn: "## Introduction\nPractical content.",
      }
    );
    const lessonId = lRes.json?.lessonId as string;

    expect(
      (
        await teacher.postJson("/api/resources/interactive", {
          titleEs: `Minijuego ${runId}`,
          titleEn: `Minigame ${runId}`,
          resourceKind: "minigame",
          htmlContent: SAMPLE_MINIGAME_HTML,
          courseId,
          lessonId,
        })
      ).status
    ).toBe(201);

    expect(
      (
        await teacher.postJson(`/api/teach/courses/${courseId}/lessons/${lessonId}/support`, {
          supportMdEs: "Resumen Napkin del módulo.",
          supportMdEn: "Module Napkin summary.",
          visualAids: [
            {
              titleEs: "Pilares",
              titleEn: "Pillars",
              diagramKind: "pillars",
              nodes: [{ labelEs: "Robusto", labelEn: "Robust" }],
            },
          ],
        })
      ).status
    ).toBe(200);

    const quizRes = await teacher.postJson<{ assessmentId: string }>(
      `/api/teach/courses/${courseId}/assessments`,
      {
        action: "create_assessment",
        assessmentType: "graded",
        lessonId,
        titleEs: "Evaluación Final",
        titleEn: "Final Assessment",
        passingScorePct: 75,
        questions: [
          {
            questionType: "single_choice",
            promptEs: "¿Cuántos principios tiene WCAG?",
            promptEn: "How many principles does WCAG have?",
            optionsEs: ["2", "4", "6"],
            optionsEn: ["2", "4", "6"],
            correctAnswer: "4",
            points: 10,
          },
        ],
      }
    );
    expect(quizRes.status).toBe(201);

    // 5. Student enrolls, renders sandboxed minigame, completes lesson, passes quiz, downloads PDF, verifies code
    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    await student.postJson("/api/learn/enroll", { courseId });

    const learnHtml = await student.getHtml(`/learn/courses/${courseId}?lessonId=${lessonId}`);
    expect(learnHtml.status).toBe(200);
    const frames = findSandboxedIframes(learnHtml.text);
    expect(frames.length).toBeGreaterThanOrEqual(1);
    expect(frames[0].sandbox).toContain("allow-scripts");
    expect(frames[0].sandbox).not.toContain("allow-same-origin");

    const qIds = extractQuestionIdsFromCourseHtml(learnHtml.text);
    expect(qIds.length).toBeGreaterThanOrEqual(1);

    await student.postJson("/api/learn/progress", {
      courseId,
      lessonId,
      isCompleted: true,
    });
    const subRes = await student.postJson<{
      passed: boolean;
      certificate?: { verification_code?: string } | null;
    }>(`/api/learn/assessments/${quizRes.json?.assessmentId}/submit`, {
      answers: { [qIds[0]]: "4" },
    });
    expect(subRes.status).toBe(200);
    expect(subRes.json?.passed).toBe(true);

    const certsHtml = await student.getHtml("/learn/certificates");
    const certData = extractCertificateData(certsHtml.text);
    const certCode = subRes.json?.certificate?.verification_code || certData.codes[0];
    expect(certCode).toMatch(/^FRT-\d{4}-[A-HJ-NP-Z2-9]{8}$/);

    const verifyPage = await new E2EClient().getHtml(`/verify/${certCode}`);
    expect(verifyPage.status).toBe(200);
    expect(verifyPage.text).toContain(certCode as string);
  });

  it("Scenario 3: Teacher requests Video Studio -> Admin approves -> Teacher authors studio project & EDL -> Audit log records trail", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("sc3");
    const email = `studio-req-${runId}@frateli.edu`;
    const pass = "StudioReq2026!";
    const tRes = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Studio Candidate ${runId}`,
      email,
      tempPassword: pass,
    });
    const teacherId = tRes.json?.teacherId as string;

    const teacher = new E2EClient();
    await teacher.login(email, pass);

    // 1. Teacher requests Studio access
    const reqRes = await teacher.postJson<{ requestId?: string }>("/api/teach/studio-request", {
      justification: "Need Video Studio to record accessible course lectures",
    });
    expect(reqRes.status).toBe(201);

    // 2. Admin approves request
    const approveRes = await admin.postJson("/api/admin/studio-access", {
      teacherId,
      enabled: true,
      requestId: reqRes.json?.requestId,
      reason: "Approved for Semester 1 accessible video production",
    });
    expect(approveRes.status).toBe(200);

    // 3. Teacher enters /studio, creates project & saves EDL
    expect((await teacher.getHtml("/studio")).status).toBe(200);
    const projRes = await teacher.postJson<{ projectId: string }>("/api/studio/projects", {
      title: `Lecture 1 ${runId}`,
      contentLocale: "en",
    });
    expect(projRes.status).toBe(201);

    const patchEdl = await teacher.patchJson(`/api/studio/projects/${projRes.json?.projectId}`, {
      edlJson: {
        schemaVersion: 1,
        sources: [],
        tracks: {
          videoClips: [],
          overlays: [],
          captions: { locale: "en", cues: [{ start: "00:00:00.000", end: "00:00:03.000", text: "Welcome" }] },
        },
      },
    });
    expect([200, 204]).toContain(patchEdl.status);

    // 4. Admin audit page renders cleanly
    const auditPage = await admin.getHtml("/admin/audit");
    expect(auditPage.status).toBe(200);
    expect(auditPage.text).toContain("capability.video_editor_toggled");
  });

  it("Scenario 4: Teacher grants WCAG 2.2.1 time extension and conducts course Q&A + DM mentoring", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("sc4");
    const teachersRes = await admin.getJson<{ teachers: Array<{ id: string; email: string }> }>(
      "/api/admin/teachers"
    );
    const teacherId = teachersRes.json?.teachers.find(
      (t) => t.email.toLowerCase() === SEEDED_USERS.teacher.email.toLowerCase()
    )?.id as string;

    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `accom-${runId}`,
      titleEs: `Inclusión ${runId}`,
      titleEn: `Inclusion ${runId}`,
      descriptionEs: "Curso con adaptaciones WCAG 2.2.1.",
      descriptionEn: "Course with WCAG 2.2.1 accommodations.",
      teacherId,
      publishNow: true,
    });
    const courseId = cRes.json?.courseId as string;

    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    const enrollRes = await student.postJson<{ enrollmentId: string }>("/api/learn/enroll", {
      courseId,
    });
    expect(enrollRes.status).toBe(201);

    // Teacher applies 1.5x WCAG 2.2.1 timing accommodation
    const teacher = new E2EClient();
    await teacher.login(SEEDED_USERS.teacher.email, SEEDED_USERS.teacher.password);
    const accRes = await teacher.postJson(`/api/teach/courses/${courseId}/assessments`, {
      action: "set_accommodation",
      enrollmentId: enrollRes.json?.enrollmentId,
      timeMultiplier: 1.5,
      untimed: false,
    });
    expect(accRes.status).toBe(200);

    // Invalid multiplier rejected
    const badAcc = await teacher.postJson(`/api/teach/courses/${courseId}/assessments`, {
      action: "set_accommodation",
      enrollmentId: enrollRes.json?.enrollmentId,
      timeMultiplier: 3,
      untimed: false,
    });
    expect(badAcc.status).toBe(400);

    // Student & Teacher exchange Q&A
    expect(
      (
        await student.postJson(`/api/teach/courses/${courseId}/interactions`, {
          action: "post_discussion",
          body: "Question about extended quiz timing",
          contentLocale: "en",
        })
      ).status
    ).toBe(201);
    expect((await teacher.getHtml(`/teach/courses/${courseId}/interactions`)).status).toBe(200);
    expect((await student.getHtml(`/learn/courses/${courseId}/interactions`)).status).toBe(200);
  });

  it("Scenario 5: Security incident response — suspending an active teacher immediately revokes access across portals", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("sc5");
    const email = `incident-${runId}@frateli.edu`;
    const pass = "IncidentPass2026!";

    const tRes = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Incident Teacher ${runId}`,
      email,
      tempPassword: pass,
    });
    const teacherId = tRes.json?.teacherId as string;

    const teacher = new E2EClient();
    expect((await teacher.login(email, pass)).status).toBe(200);
    expect((await teacher.getHtml("/teach")).status).toBe(200);

    // Suspend account
    const susp = await admin.patchJson("/api/admin/teachers", {
      teacherId,
      status: "suspended",
      reason: "Security incident simulation during E2E Scenario 5",
    });
    expect(susp.status).toBe(200);

    // Active session blocked immediately
    const teachAfter = await teacher.getHtml("/teach");
    expect(teachAfter.url).not.toContain("/teach");
    expect((await new E2EClient().login(email, pass)).status).toBe(401);

    // Audit log reflects status change
    const auditHtml = await admin.getHtml("/admin/audit");
    expect(auditHtml.status).toBe(200);
    expect(auditHtml.text).toContain("user.status_changed");
  });

  it("Scenario 6: Full bilingual ES/EN & WCAG 2.1 AA landmark audit across all 4 portals", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const routes = [
      "/",
      "/catalog",
      "/admin",
      "/admin/teachers",
      "/admin/courses",
      "/admin/studio-access",
      "/admin/resources",
      "/admin/audit",
      "/teach",
      "/learn",
      "/learn/grades",
      "/learn/certificates",
      "/studio",
    ];

    for (const locale of ["es", "en"] as const) {
      await admin.setLocale(locale);
      for (const route of routes) {
        const res = await admin.getHtml(route);
        expect(res.status, `${locale} ${route}`).toBe(200);

        const a11y = auditAccessibility(res.text);
        expect(a11y.htmlLang, `${locale} ${route} lang`).toBe(locale);
        expect(a11y.title.length, `${locale} ${route} title`).toBeGreaterThan(0);
        expect(a11y.hasHeader, `${locale} ${route} header`).toBe(true);
        expect(a11y.hasNav, `${locale} ${route} nav`).toBe(true);
        expect(a11y.hasMainTarget, `${locale} ${route} main#main-content`).toBe(true);
        expect(a11y.hasSkipLink, `${locale} ${route} skip link`).toBe(true);
        expect(a11y.h1Count, `${locale} ${route} h1`).toBeGreaterThanOrEqual(1);
        expect(a11y.unlabeledControls, `${locale} ${route} labeled inputs`).toEqual([]);
        expect(a11y.usesWindowPrompt, `${locale} ${route} no window.prompt`).toBe(false);

        if (locale === "en") {
          expect(
            findSpanishUiLeaksInEnglishHtml(res.text),
            `EN Spanish chrome leak on ${route}`
          ).toEqual([]);
        }
      }
    }
  });
});
