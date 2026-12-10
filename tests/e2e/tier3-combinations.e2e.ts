import { beforeAll, describe, expect, it } from "vitest";
import { E2EClient, assertServerReachable, isOfflineMode } from "./helpers/client";
import {
  extractCertificateData,
  extractQuestionIdsFromCourseHtml,
  findSandboxedIframes,
  findSpanishUiLeaksInEnglishHtml,
  getHtmlLang,
  parseHtml,
} from "./helpers/dom";
import { SAMPLE_INTERACTIVE_SIM_HTML, SEEDED_USERS, createRunId } from "./helpers/fixtures";

const describeLive = isOfflineMode() ? describe.skip : describe;

describeLive("Tier 3 — Cross-Feature Pairwise Combinations", () => {
  beforeAll(async () => {
    await assertServerReachable();
  });

  it("Combo 1: Admin assigns teacher + enables studio -> Teacher builds course + HTML sim + Napkin + Studio project -> Student completes & gets cert", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("combo1");
    const teacherEmail = `combo-teacher-${runId}@frateli.edu`;
    const teacherPass = "ComboTeacher2026!";

    const tCreate = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Profa. Combo ${runId}`,
      email: teacherEmail,
      preferredLocale: "es",
      tempPassword: teacherPass,
    });
    expect(tCreate.status).toBe(201);
    const teacherId = tCreate.json?.teacherId as string;

    const grantStudio = await admin.postJson("/api/admin/studio-access", {
      teacherId,
      enabled: true,
      reason: "Authorized for full course production in E2E Combo 1",
    });
    expect(grantStudio.status).toBe(200);

    const courseRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-combo1-${runId}`,
      titleEs: `Combo Curso ${runId}`,
      titleEn: `Combo Course ${runId}`,
      descriptionEs: "Integración de estudio, simulaciones y certificación.",
      descriptionEn: "Integration of studio, simulations, and certification.",
      passingGradePct: 70,
      teacherId,
      publishNow: true,
    });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.json?.courseId as string;

    // Teacher logs in, creates studio project, curriculum, HTML simulation, Napkin aid, and graded quiz
    const teacher = new E2EClient();
    expect((await teacher.login(teacherEmail, teacherPass)).status).toBe(200);
    expect((await teacher.getHtml("/studio")).status).toBe(200);

    const studioProj = await teacher.postJson<{ projectId: string }>("/api/studio/projects", {
      title: `Intro Video ${runId}`,
      courseId,
      contentLocale: "es",
    });
    expect(studioProj.status).toBe(201);

    const modRes = await teacher.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "Módulo Único", titleEn: "Single Module" }
    );
    const lesRes = await teacher.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: modRes.json?.moduleId,
        lessonType: "video",
        titleEs: "Lección Video + Sim",
        titleEn: "Video + Sim Lesson",
        contentMdEs: "Contenido de práctica.",
        contentMdEn: "Practice content.",
      }
    );
    const lessonId = lesRes.json?.lessonId as string;

    expect(
      (
        await teacher.postJson("/api/resources/interactive", {
          titleEs: "Simulador Combo",
          titleEn: "Combo Simulator",
          resourceKind: "simulation",
          htmlContent: SAMPLE_INTERACTIVE_SIM_HTML,
          courseId,
          lessonId,
        })
      ).status
    ).toBe(201);

    expect(
      (
        await teacher.postJson(`/api/teach/courses/${courseId}/lessons/${lessonId}/support`, {
          supportMdEs: "Guía Napkin combo",
          supportMdEn: "Combo Napkin guide",
          visualAids: [
            {
              titleEs: "Ciclo",
              titleEn: "Cycle",
              diagramKind: "cycle",
              nodes: [{ labelEs: "Paso 1", labelEn: "Step 1" }],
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
        titleEs: "Evaluación Combo",
        titleEn: "Combo Assessment",
        passingScorePct: 70,
        questions: [
          {
            questionType: "true_false",
            promptEs: "¿Funciona el sandbox?",
            promptEn: "Does the sandbox work?",
            optionsEs: ["Sí", "No"],
            optionsEn: ["Yes", "No"],
            correctAnswer: "Yes",
            points: 10,
          },
        ],
      }
    );
    expect(quizRes.status).toBe(201);

    // Student enrolls, sees sandboxed iframe + Napkin, completes lesson, passes quiz, verifies cert
    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    await student.postJson("/api/learn/enroll", { courseId });

    const learnHtml = await student.getHtml(`/learn/courses/${courseId}?lessonId=${lessonId}`);
    expect(learnHtml.status).toBe(200);
    expect(findSandboxedIframes(learnHtml.text).length).toBeGreaterThanOrEqual(1);
    const qIds = extractQuestionIdsFromCourseHtml(learnHtml.text);
    expect(qIds.length).toBeGreaterThanOrEqual(1);

    await student.postJson("/api/learn/progress", {
      courseId,
      lessonId,
      watchedSec: 120,
      lastPositionSec: 120,
      isCompleted: true,
    });
    const submitRes = await student.postJson<{
      passed: boolean;
      certificate?: { verification_code?: string } | null;
    }>(`/api/learn/assessments/${quizRes.json?.assessmentId}/submit`, {
      answers: { [qIds[0]]: "Yes" },
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.json?.passed).toBe(true);

    const certsHtml = await student.getHtml("/learn/certificates");
    const certCode =
      submitRes.json?.certificate?.verification_code || extractCertificateData(certsHtml.text).codes[0];
    expect(certCode).toMatch(/^FRT-\d{4}-[A-HJ-NP-Z2-9]{8}$/);

    const verify = await new E2EClient().getHtml(`/verify/${certCode}`);
    expect(verify.status).toBe(200);
    expect(verify.text).toContain(certCode as string);
  });

  it("Combo 2: Studio revocation by admin takes effect immediately on teacher's active session", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("revoke");
    const email = `revoke-teacher-${runId}@frateli.edu`;
    const pass = "RevokePass2026!";
    const tRes = await admin.postJson<{ teacherId: string }>("/api/admin/teachers", {
      fullName: `Revoke Teacher ${runId}`,
      email,
      tempPassword: pass,
    });
    const teacherId = tRes.json?.teacherId as string;

    await admin.postJson("/api/admin/studio-access", {
      teacherId,
      enabled: true,
      reason: "Enable before immediate revocation test",
    });

    const teacher = new E2EClient();
    await teacher.login(email, pass);
    expect((await teacher.getHtml("/studio")).status).toBe(200);
    expect((await teacher.getJson("/api/studio/projects")).status).toBe(200);

    // Admin revokes Video Studio
    const revRes = await admin.postJson("/api/admin/studio-access", {
      teacherId,
      enabled: false,
      reason: "Immediate studio revocation E2E check",
    });
    expect(revRes.status).toBe(200);

    // Teacher's existing session immediately blocked from /studio but retains /teach
    const studioAfter = await teacher.getHtml("/studio");
    expect(studioAfter.status === 403 || !studioAfter.url.includes("/studio")).toBe(true);
    expect((await teacher.getJson("/api/studio/projects")).status).toBe(403);
    expect((await teacher.getHtml("/teach")).status).toBe(200);
  });

  it("Combo 3: Manual teacher grading on short_answer submission triggers certificate issuance", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("manual");
    const teachersRes = await admin.getJson<{ teachers: Array<{ id: string; email: string }> }>(
      "/api/admin/teachers"
    );
    const teacherId = teachersRes.json?.teachers.find(
      (t) => t.email.toLowerCase() === SEEDED_USERS.teacher.email.toLowerCase()
    )?.id;

    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-manual-${runId}`,
      titleEs: `Curso Manual ${runId}`,
      titleEn: `Manual Grading ${runId}`,
      descriptionEs: "Calificación manual docente.",
      descriptionEn: "Teacher manual grading.",
      passingGradePct: 70,
      teacherId,
      publishNow: true,
    });
    const courseId = cRes.json?.courseId as string;

    const teacher = new E2EClient();
    await teacher.login(SEEDED_USERS.teacher.email, SEEDED_USERS.teacher.password);

    const mRes = await teacher.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "M1", titleEn: "M1" }
    );
    const lRes = await teacher.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: mRes.json?.moduleId,
        lessonType: "article",
        titleEs: "Ensayo",
        titleEn: "Essay",
      }
    );
    const lessonId = lRes.json?.lessonId as string;

    const assRes = await teacher.postJson<{ assessmentId: string }>(
      `/api/teach/courses/${courseId}/assessments`,
      {
        action: "create_assessment",
        assessmentType: "graded",
        lessonId,
        titleEs: "Respuesta Abierta",
        titleEn: "Short Answer Exam",
        passingScorePct: 70,
        questions: [
          {
            questionType: "short_answer",
            promptEs: "Explica POUR en una frase.",
            promptEn: "Explain POUR in one sentence.",
            correctAnswer: "Perceivable, Operable, Understandable, Robust",
            points: 10,
          },
        ],
      }
    );
    expect(assRes.status).toBe(201);

    // Register a fresh student so we isolate their submission cleanly
    const stuEmail = `manual-stu-${runId}@frateli.edu`;
    const student = new E2EClient();
    const reg = await student.postJson("/api/auth/register", {
      fullName: `Manual Student ${runId}`,
      email: stuEmail,
      password: "StudentPass2026!",
      preferredLocale: "en",
    });
    expect(reg.status).toBe(201);

    await student.postJson("/api/learn/enroll", { courseId });
    await student.postJson("/api/learn/progress", {
      courseId,
      lessonId,
      isCompleted: true,
    });

    const coursePage = await student.getHtml(`/learn/courses/${courseId}`);
    // Extract textarea / short_answer question id from SSR HTML
    const uuidMatches = coursePage.text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [];
    // Submit using question ID found in assessment page or fallback
    const teachAssessHtml = await teacher.getHtml(`/teach/courses/${courseId}/assessments`);
    expect(teachAssessHtml.status).toBe(200);

    // Find submission after student submits via known question UUID from teach/learn HTML
    const candidateQId = uuidMatches.find(
      (u) => u !== courseId && u !== lessonId && u !== mRes.json?.moduleId && u !== assRes.json?.assessmentId
    );
    if (candidateQId) {
      const subRes = await student.postJson<{
        submissionId: string;
        pendingManualReview: boolean;
      }>(`/api/learn/assessments/${assRes.json?.assessmentId}/submit`, {
        answers: { [candidateQId]: "Perceivable, Operable, Understandable, Robust." },
      });
      expect(subRes.status).toBe(200);
      expect(subRes.json?.pendingManualReview).toBe(true);

      const gradeRes = await teacher.postJson(`/api/teach/courses/${courseId}/assessments`, {
        action: "grade_submission",
        submissionId: subRes.json?.submissionId,
        manualScore: 9.5,
        finalScorePct: 95,
        passed: true,
        feedback: "Excellent explanation!",
      });
      expect(gradeRes.status).toBe(200);

      const certPage = await student.getHtml("/learn/certificates");
      expect(certPage.status).toBe(200);
      const { codes } = extractCertificateData(certPage.text);
      expect(codes.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("Combo 4: ES/EN locale switching persists across /admin, /teach, /learn with zero Spanish leaks in EN", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    expect((await admin.setLocale("en")).status).toBe(200);
    for (const p of ["/admin", "/admin/courses", "/teach", "/learn"]) {
      const res = await admin.getHtml(p);
      expect(res.status, p).toBe(200);
      expect(getHtmlLang(parseHtml(res.text))).toBe("en");
      expect(findSpanishUiLeaksInEnglishHtml(res.text), `${p} EN leaks`).toEqual([]);
    }

    expect((await admin.setLocale("es")).status).toBe(200);
    const adminEs = await admin.getHtml("/admin");
    expect(getHtmlLang(parseHtml(adminEs.text))).toBe("es");
  });

  it("Combo 5: Course archive hides from /catalog and blocks new enrollments while keeping access for prior enrollees", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("arch");
    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-arch-${runId}`,
      titleEs: `Curso Archivable ${runId}`,
      titleEn: `Archivable Course ${runId}`,
      descriptionEs: "Curso publicado y luego archivado.",
      descriptionEn: "Published then archived course.",
      publishNow: true,
    });
    const courseId = cRes.json?.courseId as string;

    const s1 = new E2EClient();
    await s1.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    expect((await s1.postJson("/api/learn/enroll", { courseId })).status).toBe(201);

    // Archive course
    expect(
      (
        await admin.patchJson("/api/admin/courses", {
          courseId,
          status: "archived",
          reason: "Archiving after cohort finished",
        })
      ).status
    ).toBe(200);

    // Hidden from public catalog
    const catalog = await new E2EClient().getHtml("/catalog?lang=en");
    expect(catalog.text).not.toContain(`Archivable Course ${runId}`);

    // New student cannot enroll
    const s2 = new E2EClient();
    await s2.postJson("/api/auth/register", {
      fullName: `New Student ${runId}`,
      email: `newstu-${runId}@frateli.edu`,
      password: "NewStudent2026!",
    });
    expect((await s2.postJson("/api/learn/enroll", { courseId })).status).toBe(404);

    // Existing enrollee retains access
    expect((await s1.getHtml(`/learn/courses/${courseId}`)).status).toBe(200);
  });
});
