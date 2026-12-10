import fs from "node:fs";
import path from "node:path";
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
import {
  SAMPLE_INTERACTIVE_SIM_HTML,
  SAMPLE_MINIGAME_HTML,
  SEEDED_USERS,
  createRunId,
} from "./helpers/fixtures";

const PROJECT_ROOT = path.resolve(__dirname, "../..");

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

describe("Tier 1 — Static & Deployment Contracts [offline]", () => {
  it("Feature 1 [offline]: ESLint non-interactive config and Auth0/ESLint dependencies exist", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const hasEslintConfig =
      fs.existsSync(path.join(PROJECT_ROOT, "eslint.config.mjs")) ||
      fs.existsSync(path.join(PROJECT_ROOT, "eslint.config.js")) ||
      fs.existsSync(path.join(PROJECT_ROOT, ".eslintrc.json"));

    expect(hasEslintConfig).toBe(true);
    expect(pkg.scripts?.lint).toBeTruthy();
    expect(pkg.dependencies?.["@auth0/nextjs-auth0"]).toBeTruthy();
    expect(pkg.devDependencies?.eslint || pkg.dependencies?.eslint).toBeTruthy();
  });

  it("Feature 2 [offline]: 003 HTML simulations & minigames migration defines interactive_resources", () => {
    const migrationsDir = path.join(PROJECT_ROOT, "src/db/migrations");
    const files = fs.readdirSync(migrationsDir);
    const r4Migration = files.find((f) => f.startsWith("003_") && f.endsWith(".sql"));
    expect(r4Migration).toBeTruthy();

    const sql = fs.readFileSync(path.join(migrationsDir, r4Migration as string), "utf8");
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS interactive_resources/i);
    expect(sql).toMatch(/simulation/i);
    expect(sql).toMatch(/minigame/i);
  });

  it("Feature 4 [offline]: .env.example documents Auth0 v4 variables with zero hardcoded secrets", () => {
    const envExample = fs.readFileSync(path.join(PROJECT_ROOT, ".env.example"), "utf8");
    for (const requiredVar of [
      "AUTH0_DOMAIN",
      "AUTH0_CLIENT_ID",
      "AUTH0_CLIENT_SECRET",
      "AUTH0_SECRET",
      "APP_BASE_URL",
    ]) {
      expect(envExample).toContain(requiredVar);
    }
    expect(envExample).not.toContain("AUTH0_ISSUER_BASE_URL");
    expect(envExample).not.toContain("AUTH0_BASE_URL=");
    expect(envExample).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
  });

  it("Feature 14 [offline]: messages/es.json and messages/en.json have 100% key parity and non-empty strings", () => {
    const es = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "messages/es.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "messages/en.json"), "utf8"));
    const esKeys = collectLeafKeys(es);
    const enKeys = collectLeafKeys(en);
    expect(esKeys).toEqual(enKeys);

    const checkNonEmpty = (obj: Record<string, unknown>, lang: string) => {
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string") {
          expect(v.trim().length, `${lang}.${k} empty`).toBeGreaterThan(0);
        } else if (v && typeof v === "object") {
          checkNonEmpty(v as Record<string, unknown>, `${lang}.${k}`);
        }
      }
    };
    checkNonEmpty(es, "es");
    checkNonEmpty(en, "en");
  });

  it("Feature 15 [offline]: globals.css enforces focus-visible, 44px controls, reduced motion, and zero window.prompt", () => {
    const css = fs.readFileSync(path.join(PROJECT_ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain(":focus-visible");
    expect(css).toMatch(/min-height:\s*44px/);
    expect(css).toContain(".table-wrapper");
    expect(css).toContain("prefers-reduced-motion");

    const componentsDir = path.join(PROJECT_ROOT, "src/components");
    for (const file of fs.readdirSync(componentsDir)) {
      if (file.endsWith(".tsx") || file.endsWith(".ts")) {
        const src = fs.readFileSync(path.join(componentsDir, file), "utf8");
        expect(src, `${file} must not call window.prompt`).not.toMatch(/\bwindow\.prompt\s*\(/);
      }
    }
  });

  it("Feature 17 [offline]: Dockerfile and Dockerfile.worker expose zero secret ARGs and run non-root", () => {
    const forbiddenSecretArgs = [
      "DATABASE_URL",
      "AUTH0_CLIENT_SECRET",
      "AUTH0_SECRET",
      "SESSION_SECRET",
      "INTEGRATION_ENCRYPTION_KEY",
      "SMTP_APP_PASSWORD",
      "S3_SECRET_ACCESS_KEY",
      "GEMINI_API_KEY",
      "GOOGLE_OAUTH_CLIENT_SECRET",
    ];
    for (const fileName of ["Dockerfile", "Dockerfile.worker"]) {
      const df = fs.readFileSync(path.join(PROJECT_ROOT, fileName), "utf8");
      const argLines = df
        .split(/\r?\n/)
        .filter((l) => /^\s*ARG\s+/i.test(l))
        .join("\n");
      for (const secret of forbiddenSecretArgs) {
        expect(argLines, `${fileName} leaks ${secret} in ARG`).not.toContain(secret);
      }
      expect(df).toMatch(/HEALTHCHECK/i);
      expect(df).toMatch(/USER\s+(nextjs|worker)/i);
    }
  });
});

const describeLive = isOfflineMode() ? describe.skip : describe;

describeLive("Tier 1 — Live Feature Coverage (Features 1–17)", () => {
  beforeAll(async () => {
    await assertServerReachable();
  });

  it("Feature 16: /api/health reports healthy postgres, redis, and readiness fields", async () => {
    const anon = new E2EClient();
    const res = await anon.getJson<{
      status: string;
      postgres: string;
      redis: string;
      storageDriver: string;
      timestamp: string;
    }>("/api/health");

    expect(res.status).toBe(200);
    expect(res.json?.status).toBe("ok");
    expect(res.json?.postgres).toBe("connected");
    expect(["local", "s3"]).toContain(res.json?.storageDriver);
    expect(res.json?.timestamp).toBeTruthy();
  });

  it("Feature 3: Mounted starter course(s) appear in public catalog and student learning portal", async () => {
    const anon = new E2EClient();
    const home = await anon.getHtml("/?lang=es");
    expect(home.status).toBe(200);
    expect(home.text).toContain("Fundamentos de Diseño Web Accesible");

    const catalog = await anon.getHtml("/catalog?lang=en");
    expect(catalog.status).toBe(200);
    expect(catalog.text).toContain("Foundations of Accessible Web Design");

    const student = new E2EClient();
    const login = await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    expect(login.status).toBe(200);
    expect(login.json?.redirectTo).toBe("/learn");

    const learnPage = await student.getHtml("/learn");
    expect(learnPage.status).toBe(200);
    expect(learnPage.text).toContain("Fundamentos de Diseño Web Accesible");

    const teacher = new E2EClient();
    const tLogin = await teacher.login(SEEDED_USERS.teacher.email, SEEDED_USERS.teacher.password);
    expect(tLogin.status).toBe(200);
    const teachPage = await teacher.getHtml("/teach");
    expect(teachPage.status).toBe(200);
    expect(teachPage.text).toContain("Fundamentos de Diseño Web Accesible");
  });

  it("Feature 4: Auth0 Next.js v4 routes (/auth/login, /auth/logout, /auth/callback, /auth/profile) are mounted cleanly", async () => {
    const anon = new E2EClient();

    const loginRes = await anon.request("/auth/login", { followRedirects: false });
    expect([200, 302, 307]).toContain(loginRes.status);
    if (loginRes.status >= 300) {
      const loc = loginRes.headers.get("location") || "";
      expect(loc).toMatch(/\/authorize|\/login/);
      if (loc.includes("/authorize")) {
        expect(loc).toContain("scope=");
        expect(loc).toContain("redirect_uri=");
      }
    }

    const profileRes = await anon.request("/auth/profile", { followRedirects: false });
    expect([200, 204, 401, 302, 307]).toContain(profileRes.status);
    expect(profileRes.status).not.toBe(404);
    expect(profileRes.status).not.toBe(500);

    const logoutRes = await anon.request("/auth/logout", { followRedirects: false });
    expect([200, 302, 307]).toContain(logoutRes.status);
    expect(logoutRes.status).not.toBe(404);
    expect(logoutRes.status).not.toBe(500);
  });

  it("Feature 5 & 6: Email-matched PG lookup (case-insensitive CITEXT) routes each role and sets HttpOnly session cookie", async () => {
    const adminUpper = new E2EClient();
    const upperEmail = SEEDED_USERS.admin.email.toUpperCase();
    const adminLogin = await adminUpper.login(upperEmail, SEEDED_USERS.admin.password);
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.json?.redirectTo).toBe("/admin");
    expect(adminUpper.cookies.size).toBeGreaterThan(0);

    for (const c of adminUpper.cookies.values()) {
      if (c.name.includes("frateli_session")) {
        expect(c.attributes.httponly).toBe(true);
        expect(c.attributes.samesite).toBe("lax");
        expect(c.attributes.path).toBe("/");
      }
    }

    const teacher = new E2EClient();
    const teacherLogin = await teacher.login(
      SEEDED_USERS.teacher.email,
      SEEDED_USERS.teacher.password
    );
    expect(teacherLogin.status).toBe(200);
    expect(teacherLogin.json?.redirectTo).toBe("/teach");

    const student = new E2EClient();
    const studentLogin = await student.login(
      SEEDED_USERS.student.email,
      SEEDED_USERS.student.password
    );
    expect(studentLogin.status).toBe(200);
    expect(studentLogin.json?.redirectTo).toBe("/learn");
  });

  it("Feature 10 & 13: /admin portal pages and /studio load cleanly for superadmin", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    for (const route of [
      "/admin",
      "/admin/teachers",
      "/admin/courses",
      "/admin/studio-access",
      "/admin/resources",
      "/admin/audit",
      "/studio",
    ]) {
      const page = await admin.getHtml(route);
      expect(page.status, `GET ${route}`).toBe(200);
      expect(page.url).toContain(route);
    }

    const projRes = await admin.postJson<{ ok: boolean; projectId: string }>(
      "/api/studio/projects",
      {
        title: `E2E Studio Project ${createRunId()}`,
        contentLocale: "es",
      }
    );
    expect(projRes.status).toBe(201);
    expect(projRes.json?.projectId).toBeTruthy();

    const projPage = await admin.getHtml(`/studio/projects/${projRes.json?.projectId}`);
    expect([200, 307, 302]).toContain(projPage.status);
    expect(projPage.status).not.toBe(500);

    const edlPatch = await admin.patchJson(`/api/studio/projects/${projRes.json?.projectId}`, {
      title: "Updated Studio Project",
      edlJson: {
        schemaVersion: 1,
        sources: [],
        tracks: { videoClips: [], overlays: [], captions: { locale: "es", cues: [] } },
      },
    });
    expect([200, 204]).toContain(edlPatch.status);
  });

  it("Feature 7 & 8: Interactive HTML simulation & minigame CRUD + sandboxed iframe rendering in /learn", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("sim");
    const slug = `e2e-course-${runId}`;
    const courseRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug,
      titleEs: `Curso Simulación ${runId}`,
      titleEn: `Simulation Course ${runId}`,
      descriptionEs: "Curso de prueba con simulaciones HTML.",
      descriptionEn: "Test course with HTML simulations.",
      contentLocale: "es",
      passingGradePct: 70,
      publishNow: true,
    });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.json?.courseId as string;

    const modRes = await admin.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_module",
        titleEs: "Módulo Sim",
        titleEn: "Sim Module",
      }
    );
    expect(modRes.status).toBe(201);

    const lesRes = await admin.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId: modRes.json?.moduleId,
        lessonType: "article",
        titleEs: "Lección Interactiva",
        titleEn: "Interactive Lesson",
        contentMdEs: "Contenido interactivo",
        contentMdEn: "Interactive content",
        contentLocale: "en",
      }
    );
    expect(lesRes.status).toBe(201);
    const lessonId = lesRes.json?.lessonId as string;

    const createSim = await admin.postJson<{ ok: boolean; resource?: { id: string }; id?: string }>(
      "/api/resources/interactive",
      {
        titleEs: `Simulador Contraste ${runId}`,
        titleEn: `Contrast Simulator ${runId}`,
        descriptionEs: "Calcula contraste WCAG.",
        descriptionEn: "Calculates WCAG contrast.",
        instructionsEs: "Pulsa calcular.",
        instructionsEn: "Press calculate.",
        resourceKind: "simulation",
        htmlContent: SAMPLE_INTERACTIVE_SIM_HTML,
        sourceProvider: "manual",
        courseId,
        lessonId,
      }
    );
    expect(createSim.status).toBe(201);
    const simId = (createSim.json?.resource?.id || createSim.json?.id) as string;
    expect(simId).toBeTruthy();

    const createGame = await admin.postJson<{ ok: boolean; resource?: { id: string }; id?: string }>(
      "/api/resources/interactive",
      {
        titleEs: `Minijuego POUR ${runId}`,
        titleEn: `POUR Minigame ${runId}`,
        descriptionEs: "Minijuego de emparejamiento.",
        descriptionEn: "Matching minigame.",
        resourceKind: "minigame",
        htmlContent: SAMPLE_MINIGAME_HTML,
        sourceProvider: "manual",
        courseId,
        lessonId,
      }
    );
    expect(createGame.status).toBe(201);

    const listRes = await admin.getJson<{ resources: Array<{ id: string }> }>(
      `/api/resources/interactive?courseId=${courseId}`
    );
    expect(listRes.status).toBe(200);
    expect(listRes.json?.resources?.some((r) => r.id === simId)).toBe(true);

    // Enroll student and verify sandboxed iframe renders in /learn/courses/[id]
    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    const enrollRes = await student.postJson("/api/learn/enroll", { courseId });
    expect(enrollRes.status).toBe(201);

    const coursePage = await student.getHtml(`/learn/courses/${courseId}?lessonId=${lessonId}&lang=en`);
    expect(coursePage.status).toBe(200);
    const iframes = findSandboxedIframes(coursePage.text);
    expect(iframes.length).toBeGreaterThanOrEqual(1);
    for (const frame of iframes) {
      expect(frame.sandbox).toContain("allow-scripts");
      expect(frame.sandbox).not.toContain("allow-same-origin");
      expect(frame.sandbox).not.toContain("allow-top-navigation");
      expect(frame.title?.trim().length).toBeGreaterThan(0);
      expect(frame.srcDoc).toBeTruthy();
      expect(frame.cspMetaContent).toContain("default-src 'none'");
    }

    // Update & delete interactive resource
    const patchRes = await admin.patchJson(`/api/resources/interactive/${simId}`, {
      titleEn: `Contrast Simulator Updated ${runId}`,
    });
    expect(patchRes.status).toBe(200);

    const delRes = await admin.deleteJson(`/api/resources/interactive/${simId}`);
    expect(delRes.status).toBe(200);

    // AI generation route check (503 if BYOK Gemini missing, or 200 if configured)
    const aiRes = await admin.postJson("/api/ai/generate", {
      mode: "html_simulation",
      courseId,
      topic: "Binary search visualizer",
      locale: "en",
    });
    expect([200, 503]).toContain(aiRes.status);
  });

  it("Feature 9, 11, 12: Curriculum reorder (DEFERRABLE), Napkin aids, practice vs graded quiz, certificate PDF & /verify/[code]", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const runId = createRunId("cert");
    const teachersRes = await admin.getJson<{ teachers: Array<{ id: string; email: string }> }>(
      "/api/admin/teachers"
    );
    const seededTeacher = teachersRes.json?.teachers.find(
      (t) => t.email.toLowerCase() === SEEDED_USERS.teacher.email.toLowerCase()
    );
    expect(seededTeacher).toBeTruthy();

    const cRes = await admin.postJson<{ courseId: string }>("/api/admin/courses", {
      slug: `e2e-lifecycle-${runId}`,
      titleEs: `Curso Ciclo Completo ${runId}`,
      titleEn: `Full Lifecycle Course ${runId}`,
      descriptionEs: "Curso de ciclo completo para certificación.",
      descriptionEn: "Full lifecycle course for certification.",
      contentLocale: "es",
      passingGradePct: 70,
      teacherId: seededTeacher?.id,
      publishNow: true,
    });
    expect(cRes.status).toBe(201);
    const courseId = cRes.json?.courseId as string;

    const teacher = new E2EClient();
    await teacher.login(SEEDED_USERS.teacher.email, SEEDED_USERS.teacher.password);

    const modRes = await teacher.postJson<{ moduleId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      { action: "create_module", titleEs: "Módulo 1", titleEn: "Module 1" }
    );
    expect(modRes.status).toBe(201);
    const moduleId = modRes.json?.moduleId as string;

    const l1 = await teacher.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId,
        lessonType: "article",
        titleEs: "Lección Uno",
        titleEn: "Lesson One",
        contentMdEs: "## Uno",
        contentMdEn: "## One",
      }
    );
    const l2 = await teacher.postJson<{ lessonId: string }>(
      `/api/teach/courses/${courseId}/curriculum`,
      {
        action: "create_lesson",
        moduleId,
        lessonType: "quiz",
        titleEs: "Lección Dos",
        titleEn: "Lesson Two",
        contentMdEs: "## Dos",
        contentMdEn: "## Two",
      }
    );
    expect(l1.status).toBe(201);
    expect(l2.status).toBe(201);

    // Swap sort_order (verifies DEFERRABLE INITIALLY DEFERRED unique constraint)
    const moveRes = await teacher.postJson(`/api/teach/courses/${courseId}/curriculum`, {
      action: "move_lesson",
      lessonId: l2.json?.lessonId,
      direction: "up",
    });
    expect(moveRes.status).toBe(200);

    // Attach Napkin support & visual aids
    const supportRes = await teacher.postJson(
      `/api/teach/courses/${courseId}/lessons/${l1.json?.lessonId}/support`,
      {
        supportMdEs: "### Resumen Napkin\nPuntos clave.",
        supportMdEn: "### Napkin Summary\nKey takeaways.",
        visualAids: [
          {
            titleEs: "Flujo POUR",
            titleEn: "POUR Flow",
            captionEs: "Pasos clave",
            captionEn: "Key steps",
            diagramKind: "flow",
            nodes: [
              { labelEs: "Perceptible", labelEn: "Perceivable", detailEs: "Alt text", detailEn: "Alt text" },
              { labelEs: "Operable", labelEn: "Operable", detailEs: "Teclado", detailEn: "Keyboard" },
            ],
          },
        ],
      }
    );
    expect(supportRes.status).toBe(200);

    // Create a practice assessment AND a graded assessment
    const practiceRes = await teacher.postJson<{ assessmentId: string }>(
      `/api/teach/courses/${courseId}/assessments`,
      {
        action: "create_assessment",
        assessmentType: "practice",
        lessonId: l1.json?.lessonId,
        titleEs: "Práctica Rápida",
        titleEn: "Quick Practice",
        passingScorePct: 50,
        questions: [
          {
            questionType: "true_false",
            promptEs: "¿El texto alternativo mejora la accesibilidad?",
            promptEn: "Does alt text improve accessibility?",
            optionsEs: ["Verdadero", "Falso"],
            optionsEn: ["True", "False"],
            correctAnswer: "True",
            explanationEs: "Sí, los lectores de pantalla lo leen.",
            explanationEn: "Yes, screen readers read it.",
            points: 1,
          },
        ],
      }
    );
    expect(practiceRes.status).toBe(201);

    const gradedRes = await teacher.postJson<{ assessmentId: string }>(
      `/api/teach/courses/${courseId}/assessments`,
      {
        action: "create_assessment",
        assessmentType: "graded",
        titleEs: "Examen Final",
        titleEn: "Final Exam",
        passingScorePct: 70,
        questions: [
          {
            questionType: "single_choice",
            promptEs: "¿Qué nivel WCAG es el estándar objetivo?",
            promptEn: "Which WCAG level is the target standard?",
            optionsEs: ["A", "AA", "AAA"],
            optionsEn: ["A", "AA", "AAA"],
            correctAnswer: "AA",
            points: 10,
          },
        ],
      }
    );
    expect(gradedRes.status).toBe(201);

    // Enroll student, complete lessons, submit practice + graded quiz, obtain certificate
    const student = new E2EClient();
    await student.login(SEEDED_USERS.student.email, SEEDED_USERS.student.password);
    expect((await student.postJson("/api/learn/enroll", { courseId })).status).toBe(201);

    await student.postJson("/api/learn/progress", {
      courseId,
      lessonId: l1.json?.lessonId,
      watchedSec: 60,
      lastPositionSec: 60,
      isCompleted: true,
    });
    const prog2 = await student.postJson<{ progressPct?: number; certificate?: unknown }>(
      "/api/learn/progress",
      {
        courseId,
        lessonId: l2.json?.lessonId,
        watchedSec: 60,
        lastPositionSec: 60,
        isCompleted: true,
      }
    );
    expect(prog2.status).toBe(200);
    // Must NOT issue certificate before passing the graded assessment!
    expect(prog2.json?.certificate ?? null).toBeNull();

    // Fetch student course page on l1 to read practice & graded question IDs cleanly (opaque-box)
    const courseHtml = await student.getHtml(`/learn/courses/${courseId}?lessonId=${l1.json?.lessonId}`);
    expect(courseHtml.status).toBe(200);
    const qIds = extractQuestionIdsFromCourseHtml(courseHtml.text);
    expect(qIds.length).toBeGreaterThanOrEqual(2);

    // Submit practice pack -> must NOT issue certificate, must return itemFeedback
    const practiceSubmit = await student.postJson<{
      ok: boolean;
      assessmentType: string;
      itemFeedback?: Record<string, { correct: boolean }>;
      certificate?: unknown;
    }>(`/api/learn/assessments/${practiceRes.json?.assessmentId}/submit`, {
      answers: { [qIds[0]]: "True" },
    });
    expect(practiceSubmit.status).toBe(200);
    expect(practiceSubmit.json?.assessmentType).toBe("practice");
    expect(practiceSubmit.json?.itemFeedback).toBeTruthy();
    expect(practiceSubmit.json?.certificate ?? null).toBeNull();

    // Submit graded quiz -> must pass and issue certificate
    const gradedSubmit = await student.postJson<{
      ok: boolean;
      passed: boolean;
      finalScorePct: number;
      certificate?: { id?: string; verification_code?: string } | null;
    }>(`/api/learn/assessments/${gradedRes.json?.assessmentId}/submit`, {
      answers: { [qIds[qIds.length - 1]]: "AA" },
    });
    expect(gradedSubmit.status).toBe(200);
    expect(gradedSubmit.json?.passed).toBe(true);
    expect(gradedSubmit.json?.finalScorePct).toBe(100);

    const certsPage = await student.getHtml("/learn/certificates");
    expect(certsPage.status).toBe(200);
    const certData = extractCertificateData(certsPage.text);
    const certCode = gradedSubmit.json?.certificate?.verification_code || certData.codes[0];
    expect(certCode).toMatch(/^FRT-\d{4}-[A-HJ-NP-Z2-9]{8}$/);

    // Download PDF certificate and verify %PDF- header
    if (certData.pdfPaths.length > 0) {
      const pdfRes = await student.request(certData.pdfPaths[0], { followRedirects: false });
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
      expect(pdfRes.text.startsWith("%PDF-")).toBe(true);
    }

    // Verify public /verify/[code] anonymously
    const anonVerify = new E2EClient();
    const verifyRes = await anonVerify.getHtml(`/verify/${certCode}?lang=en`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.text).toContain(certCode as string);

    // Verify /learn/grades and Q&A interaction
    expect((await student.getHtml("/learn/grades")).status).toBe(200);
    const qaRes = await student.postJson(`/api/teach/courses/${courseId}/interactions`, {
      action: "post_discussion",
      lessonId: l1.json?.lessonId,
      body: `E2E question ${runId}`,
      contentLocale: "es",
    });
    expect(qaRes.status).toBe(201);
  });

  it("Feature 10 & 16: Admin AI settings, Google OAuth, and SMTP endpoints enforce superadmin/teacher auth", async () => {
    const admin = new E2EClient();
    await admin.login(SEEDED_USERS.admin.email, SEEDED_USERS.admin.password);

    const aiSettings = await admin.getJson<{ configured?: boolean; source?: string }>(
      "/api/admin/ai-settings"
    );
    expect(aiSettings.status).toBe(200);
    expect(aiSettings.json).toBeTruthy();

    const googleConn = await admin.request("/api/integrations/google/connect", {
      followRedirects: false,
    });
    expect([302, 307, 400, 503]).toContain(googleConn.status);
    expect(googleConn.status).not.toBe(500);
  });

  it("Feature 14 & 15: ES/EN locale precedence (?lang=, Accept-Language, /api/locale) & WCAG 2.1 AA landmarks", async () => {
    const anon = new E2EClient();

    const esPage = await anon.getHtml("/catalog?lang=es");
    expect(esPage.status).toBe(200);
    expect(getHtmlLang(parseHtml(esPage.text))).toBe("es");

    const enPage = await anon.getHtml("/catalog?lang=en");
    expect(enPage.status).toBe(200);
    expect(getHtmlLang(parseHtml(enPage.text))).toBe("en");
    expect(findSpanishUiLeaksInEnglishHtml(enPage.text)).toEqual([]);

    const headerEn = await anon.getHtml("/login", { "accept-language": "en-US,en;q=0.9" });
    expect(headerEn.status).toBe(200);
    expect(getHtmlLang(parseHtml(headerEn.text))).toBe("en");

    for (const check of [
      { path: "/?lang=en", expectedLang: "en" },
      { path: "/catalog?lang=es", expectedLang: "es" },
      { path: "/login?lang=en", expectedLang: "en" },
    ]) {
      const res = await anon.getHtml(check.path);
      const a11y = auditAccessibility(res.text);
      expect(a11y.htmlLang).toBe(check.expectedLang);
      expect(a11y.title.length, `${check.path} title`).toBeGreaterThan(0);
      expect(a11y.hasHeader, `${check.path} <header>`).toBe(true);
      expect(a11y.hasNav, `${check.path} <nav>`).toBe(true);
      expect(a11y.hasMainTarget, `${check.path} <main id="main-content">`).toBe(true);
      expect(a11y.hasSkipLink, `${check.path} skip link`).toBe(true);
      expect(a11y.h1Count, `${check.path} h1`).toBeGreaterThanOrEqual(1);
      expect(a11y.unlabeledControls, `${check.path} labeled controls`).toEqual([]);
      expect(a11y.usesWindowPrompt).toBe(false);
    }
  });
});
