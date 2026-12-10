import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

(globalThis as unknown as { React: typeof React }).React = React;

const { mockGetLocale } = vi.hoisted(() => ({
  mockGetLocale: vi.fn(async (): Promise<"es" | "en"> => "es"),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => null),
}));

vi.mock("@/i18n", async () => {
  const format = await import("@/i18n/format");
  return {
    ...format,
    getLocale: mockGetLocale,
  };
});

import { generateMetadata } from "@/app/layout";
import { InteractiveHtmlPlayer } from "@/components/InteractiveHtmlPlayer";
import { InteractiveResourceBuilder } from "@/components/InteractiveResourceBuilder";
import { PreferencesClient } from "@/components/PreferencesClient";
import { StudentCourseClient } from "@/components/StudentCourseClient";
import { TeacherCourseClient } from "@/components/TeacherCourseClient";
import { AdminTeachersClient } from "@/components/AdminTeachersClient";
import { TeacherAssessmentsClient } from "@/components/TeacherAssessmentsClient";
import type { InteractiveResourceRecord } from "@/lib/interactive-resources";

const SAMPLE_RESOURCE: InteractiveResourceRecord = {
  id: "44444444-4444-4444-8444-444444444444",
  slug: "wcag-contrast-simulator",
  title_es: "Simulador de Contraste WCAG",
  title_en: "WCAG Contrast Simulator",
  description_es: "Prueba ratios de contraste.",
  description_en: "Test contrast ratios.",
  resource_kind: "simulation",
  html_content: "<main><h1>Contrast</h1><script>window.x=1;</script></main>",
  instructions_es: "Ajusta los colores.",
  instructions_en: "Adjust the colors.",
  topic_prompt: "WCAG",
  source_provider: "manual",
  course_id: "11111111-1111-4111-8111-111111111111",
  lesson_id: "33333333-3333-4333-8333-333333333333",
  created_by: "00000000-0000-4000-8000-000000000002",
  is_published: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  course_title_es: "Curso Demo",
  course_title_en: "Demo Course",
  lesson_title_es: "Lección 1",
  lesson_title_en: "Lesson 1",
};

describe("Stage B UI Components, R4 Wiring, i18n & WCAG 2.1 AA", () => {
  it("InteractiveHtmlPlayer renders strict sandboxed iframe without allow-same-origin and with CSP srcDoc", () => {
    const html = renderToStaticMarkup(
      React.createElement(InteractiveHtmlPlayer, {
        title: "WCAG Contrast Simulator",
        description: "Test contrast",
        instructions: "Slide the bar",
        kind: "simulation",
        htmlContent: SAMPLE_RESOURCE.html_content,
        lang: "en",
      })
    );

    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).not.toContain("allow-same-origin");
    expect(html).not.toContain("allow-top-navigation");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src &#x27;none&#x27;");
    expect(html).toContain("Interactive Simulation");
    expect(html).toContain("Fullscreen");
    expect(html).toContain("Reset");
  });

  it("InteractiveResourceBuilder renders admin and teach modes cleanly in English without Spanish leaks", () => {
    const html = renderToStaticMarkup(
      React.createElement(InteractiveResourceBuilder, {
        locale: "en",
        mode: "teach",
        aiConfigured: true,
        initialResources: [SAMPLE_RESOURCE],
        fixedCourseId: "11111111-1111-4111-8111-111111111111",
        activeLessonId: "33333333-3333-4333-8333-333333333333",
        lessons: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            course_id: "11111111-1111-4111-8111-111111111111",
            title_es: "Lección 1",
            title_en: "Lesson 1",
          },
        ],
      })
    );

    expect(html).toContain("Interactive HTML Simulations &amp; Minigames");
    expect(html).toContain("Generate with Gemini AI");
    expect(html).toContain("WCAG Contrast Simulator");
    expect(html).not.toContain("Simulación interactiva");
    expect(html).not.toContain("Adjuntar a lección");
  });

  it("PreferencesClient renders WCAG 2.1.4 keyboard shortcut options and shortcut table in ES and EN", () => {
    const htmlEn = renderToStaticMarkup(
      React.createElement(PreferencesClient, {
        locale: "en",
        initialPreferredLocale: "en",
        initialShortcutsMode: "modifier_only",
        initialTimeZone: "America/New_York",
      })
    );

    expect(htmlEn).toContain("Account &amp; Accessibility Preferences");
    expect(htmlEn).toContain("Modifier-only shortcuts");
    expect(htmlEn).toContain("Alt + Space");
    expect(htmlEn).not.toContain("Atajos de teclado");

    const htmlEs = renderToStaticMarkup(
      React.createElement(PreferencesClient, {
        locale: "es",
        initialPreferredLocale: "es",
        initialShortcutsMode: "single_key",
        initialTimeZone: "UTC",
      })
    );
    expect(htmlEs).toContain("Preferencias de Cuenta y Accesibilidad");
    expect(htmlEs).toContain("Space / K");
  });

  it("StudentCourseClient renders .course-layout, multi_choice checkboxes, InteractiveHtmlPlayer, and previewer disabled controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(StudentCourseClient, {
        course: {
          id: "11111111-1111-4111-8111-111111111111",
          title_es: "Curso Demo",
          title_en: "Demo Course",
          passing_grade_pct: "70",
        },
        enrollment: null,
        modules: [{ id: "m1", title_es: "Módulo 1", title_en: "Module 1" }],
        lessons: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            module_id: "m1",
            lesson_type: "article",
            title_es: "Lección 1",
            title_en: "Lesson 1",
            completed: false,
            interactiveCount: 1,
          },
        ],
        activeLesson: {
          id: "33333333-3333-4333-8333-333333333333",
          title: "Lesson 1",
          contentLocale: "en",
          htmlContent: "<p>Lesson body</p>",
          supportHtml: "",
          visualAids: [],
          interactiveResources: [SAMPLE_RESOURCE],
          videoUrl: null,
          vttUrl: null,
          resources: [],
          completed: false,
        },
        assessments: [
          {
            id: "a1",
            lesson_id: null,
            assessment_type: "graded",
            title_es: "Examen",
            title_en: "Exam",
            passing_score_pct: "70",
            time_limit_min: 30,
            max_attempts: 3,
            attemptsUsed: 0,
            questions: [
              {
                id: "55555555-5555-4555-8555-555555555555",
                question_type: "multi_choice",
                prompt_es: "Elige dos",
                prompt_en: "Pick two",
                options_json: { es: ["A", "B", "C"], en: ["A", "B", "C"] },
              },
            ],
          },
        ],
        calendarEvents: [],
        locale: "en",
      })
    );

    expect(html).toContain('class="course-layout"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('name="q-55555555-5555-4555-8555-555555555555"');
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).toContain("Instructor/Admin preview mode:");
    expect(html).toContain("Start timer");
    expect(html).toContain("disabled");
  });

  it("TeacherCourseClient, AdminTeachersClient, and TeacherAssessmentsClient expose accessible labels, lessonType selector, and zero window.prompt", () => {
    const teachHtml = renderToStaticMarkup(
      React.createElement(TeacherCourseClient, {
        course: {
          id: "11111111-1111-4111-8111-111111111111",
          title_es: "Curso Demo",
          title_en: "Demo Course",
          status: "draft",
          content_locale: "en",
        },
        modules: [{ id: "m1", title_es: "Módulo 1", title_en: "Module 1", sort_order: 0 }],
        lessons: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            module_id: "m1",
            lesson_type: "video",
            title_es: "Lección Video",
            title_en: "Video Lesson",
            support_md_es: "",
            support_md_en: "",
            visual_aids: [],
            sort_order: 0,
            video_asset_id: "66666666-6666-4666-8666-666666666666",
            vtt_es_key: null,
            vtt_en_key: null,
          },
        ],
        resources: [],
        interactiveResources: [SAMPLE_RESOURCE],
        calendarEvents: [],
        aiConfigured: true,
        googleConnected: false,
        canStudio: true,
        canPublishCourses: false,
        storageQuotaBytes: 1073741824,
        usedStorageBytes: 0,
        initialSuggestedLessonId: null,
        locale: "en",
      })
    );

    expect(teachHtml).toContain('id="l-type"');
    expect(teachHtml).toContain('for="diag-custom-image"');
    expect(teachHtml).toContain("Submit for Review");
    expect(teachHtml).toContain("WCAG 1.2.2: Missing .vtt");
    expect(teachHtml).toContain('id="recursos-interactivos"');

    const teachersHtml = renderToStaticMarkup(
      React.createElement(AdminTeachersClient, {
        initialTeachers: [
          {
            id: "00000000-0000-4000-8000-000000000002",
            email: "docente@frateli.edu",
            full_name: "Docente Demo",
            status: "invited",
            preferred_locale: "en",
            video_editor_enabled: false,
            storage_quota_bytes: "10737418240",
            invite_expires_at: "2026-12-31T00:00:00.000Z",
            specialty_es: "General",
            can_publish_courses: true,
            used_bytes: "0",
          },
        ],
        locale: "en",
      })
    );
    expect(teachersHtml).toContain("Resend invite");
    expect(teachersHtml).toContain("Revoke invite");
    expect(teachersHtml).toContain("<dialog");

    const assHtml = renderToStaticMarkup(
      React.createElement(TeacherAssessmentsClient, {
        course: { id: "c1", title_es: "Curso", title_en: "Course" },
        assessments: [],
        submissions: [
          {
            id: "s1",
            student_name: "Student",
            assessment_title_es: "Quiz ES",
            assessment_title_en: "Quiz EN",
            attempt_no: 1,
            final_score_pct: null,
            passed: null,
          },
        ],
        enrollments: [],
        locale: "en",
      })
    );
    expect(assHtml).toContain("Quiz EN");
    expect(assHtml).toContain("<dialog");
    expect(assHtml).not.toContain("Opción A");

    // Static check: no window.prompt, window.confirm, or alert( in any component
    const componentsDir = path.resolve(process.cwd(), "src/components");
    for (const file of fs.readdirSync(componentsDir)) {
      if (!file.endsWith(".tsx")) continue;
      const source = fs.readFileSync(path.join(componentsDir, file), "utf-8");
      expect(source).not.toMatch(/window\.prompt\s*\(/);
      expect(source).not.toMatch(/window\.confirm\s*\(/);
      expect(source).not.toMatch(/\balert\s*\(/);
    }
  });

  it("TeacherCourseClient exposes descriptive aria-label and 44px width on lesson reorder buttons in EN and ES", () => {
    const baseProps = {
      course: {
        id: "11111111-1111-4111-8111-111111111111",
        title_es: "Curso Demo",
        title_en: "Demo Course",
        status: "draft" as const,
        content_locale: "en" as const,
      },
      modules: [{ id: "m1", title_es: "Módulo 1", title_en: "Module 1", sort_order: 0 }],
      lessons: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          module_id: "m1",
          lesson_type: "article" as const,
          title_es: "Lección Uno",
          title_en: "Lesson One",
          support_md_es: "",
          support_md_en: "",
          visual_aids: [],
          sort_order: 0,
          video_asset_id: null,
          vtt_es_key: null,
          vtt_en_key: null,
        },
        {
          id: "33333333-3333-4333-8333-333333333334",
          module_id: "m1",
          lesson_type: "article" as const,
          title_es: "Lección Dos",
          title_en: "Lesson Two",
          support_md_es: "",
          support_md_en: "",
          visual_aids: [],
          sort_order: 1,
          video_asset_id: null,
          vtt_es_key: null,
          vtt_en_key: null,
        },
      ],
      resources: [],
      interactiveResources: [],
      calendarEvents: [],
      aiConfigured: false,
      googleConnected: false,
      canStudio: false,
      canPublishCourses: false,
      storageQuotaBytes: 1073741824,
      usedStorageBytes: 0,
      initialSuggestedLessonId: null,
    };

    const htmlEn = renderToStaticMarkup(
      React.createElement(TeacherCourseClient, { ...baseProps, locale: "en" })
    );
    expect(htmlEn).toContain('aria-label="Move module Module 1 up"');
    expect(htmlEn).toContain('aria-label="Move module Module 1 down"');
    expect(htmlEn).toMatch(/<button[^>]*min-width:44px[^>]*aria-label="Move module Module 1 up"/);
    expect(htmlEn).toMatch(/<button[^>]*min-width:44px[^>]*aria-label="Move module Module 1 down"/);
    expect(htmlEn).toContain('aria-label="Move lesson Lesson One up"');
    expect(htmlEn).toContain('aria-label="Move lesson Lesson Two down"');
    expect(htmlEn).toContain("min-width:44px");

    const htmlEs = renderToStaticMarkup(
      React.createElement(TeacherCourseClient, { ...baseProps, locale: "es" })
    );
    expect(htmlEs).toContain('aria-label="Subir módulo Módulo 1"');
    expect(htmlEs).toContain('aria-label="Bajar módulo Módulo 1"');
    expect(htmlEs).toContain('aria-label="Subir lección Lección Uno"');
    expect(htmlEs).toContain('aria-label="Bajar lección Lección Dos"');
  });

  it("StudentCourseClient scopes fallback lang strictly to .prose containers (WCAG 3.1.2)", () => {
    const htmlWithFallback = renderToStaticMarkup(
      React.createElement(StudentCourseClient, {
        course: {
          id: "11111111-1111-4111-8111-111111111111",
          title_es: "Curso Demo",
          title_en: "Demo Course",
          passing_grade_pct: "70",
        },
        enrollment: null,
        modules: [{ id: "m1", title_es: "Módulo 1", title_en: "Module 1" }],
        lessons: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            module_id: "m1",
            lesson_type: "article",
            title_es: "Lección 1",
            title_en: "Lesson 1",
            completed: false,
          },
        ],
        activeLesson: {
          id: "33333333-3333-4333-8333-333333333333",
          title: "Lesson 1",
          contentLocale: "es",
          contentFallbackLocale: "es",
          supportFallbackLocale: undefined,
          htmlContent: "<p>Contenido en español</p>",
          supportHtml: "<p>English study guide</p>",
          visualAids: [],
          interactiveResources: [],
          videoUrl: null,
          vttUrl: null,
          resources: [],
          completed: false,
        },
        assessments: [],
        calendarEvents: [],
        locale: "en",
      })
    );

    expect(htmlWithFallback).toContain('<article class="card stack">');
    expect(htmlWithFallback).not.toContain('<article class="card stack" lang=');
    expect(htmlWithFallback).toContain('<div class="prose" lang="es"><p>Contenido en español</p></div>');
    expect(htmlWithFallback).toContain('<div class="prose"><p>English study guide</p></div>');
  });

  it("RootLayout generateMetadata localizes title and description for ES and EN", async () => {
    mockGetLocale.mockResolvedValueOnce("es");
    const metaEs = await generateMetadata();
    expect(metaEs.title).toEqual({
      template: "%s — Frateli Campus Virtual",
      default: "Frateli Campus Virtual — LMS",
    });
    expect(metaEs.description).toContain("Plataforma LMS bilingüe (ES/EN)");

    mockGetLocale.mockResolvedValueOnce("en");
    const metaEn = await generateMetadata();
    expect(metaEn.title).toEqual({
      template: "%s — Frateli Virtual Campus",
      default: "Frateli Virtual Campus — LMS",
    });
    expect(metaEn.description).toContain("WCAG 2.1 AA accessible bilingual (ES/EN) LMS platform");
  });
});
