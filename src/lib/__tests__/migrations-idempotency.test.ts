import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockHashPassword, mockRunMigrations } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockHashPassword: vi.fn(async (password: string) => `hashed:${password}`),
  mockRunMigrations: vi.fn(async () => undefined),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../crypto", () => ({
  hashPassword: mockHashPassword,
}));

vi.mock("../../db/migrate-lib", () => ({
  runMigrations: mockRunMigrations,
}));

import { seed } from "../../db/seed";

const callsDuringSeedImport =
  mockRunMigrations.mock.calls.length + mockQuery.mock.calls.length;

const rootDir = path.resolve(__dirname, "../../..");

describe("SQL migrations 003/004, seed.ts idempotency & Docker secret hygiene", () => {
  const sql003 = fs.readFileSync(
    path.join(rootDir, "src/db/migrations/003_html_simulations_and_minigames.sql"),
    "utf8"
  );
  const sql004 = fs.readFileSync(
    path.join(rootDir, "src/db/migrations/004_starter_courses.sql"),
    "utf8"
  );
  const seedTs = fs.readFileSync(path.join(rootDir, "src/db/seed.ts"), "utf8");
  const dockerfile = fs.readFileSync(path.join(rootDir, "Dockerfile"), "utf8");
  const dockerfileWorker = fs.readFileSync(
    path.join(rootDir, "Dockerfile.worker"),
    "utf8"
  );

  it("003 defines interactive_resources idempotently and extends ai_generations_generation_type_check", () => {
    expect(sql003).toContain("CREATE TABLE IF NOT EXISTS interactive_resources");
    expect(sql003).toContain("CHECK (resource_kind IN ('simulation', 'minigame'))");
    expect(sql003).toContain("trg_interactive_resources_updated_at");
    expect(sql003).toContain("'html_simulation'");
    expect(sql003).toContain("'html_minigame'");
  });

  it("004 and seed.ts avoid ON CONFLICT on deferrable sort_order constraints", () => {
    for (const content of [sql004, seedTs]) {
      expect(content).not.toMatch(/ON\s+CONFLICT\s*\(\s*course_id\s*,\s*sort_order\s*\)/i);
      expect(content).not.toMatch(/ON\s+CONFLICT\s*\(\s*module_id\s*,\s*sort_order\s*\)/i);
      expect(content).not.toMatch(/ON\s+CONFLICT\s*\(\s*assessment_id\s*,\s*sort_order\s*\)/i);
    }
  });

  it("004 and seed.ts preserve admin@frateli.edu existing password_hash and full_name", () => {
    expect(sql004).not.toMatch(/DO\s+UPDATE[^;]*password_hash/i);
    expect(seedTs).not.toMatch(/DO\s+UPDATE[^;]*password_hash/i);
    expect(seedTs).not.toMatch(/DO\s+UPDATE[^;]*full_name\s*=\s*EXCLUDED\.full_name/i);
  });

  it("004 mounts 2 bilingual starter courses, modules, lessons, Napkin aids, assessments, and 2 offline-safe interactive HTML resources", () => {
    expect(sql004).toContain("'fundamentos-diseno-accesible'");
    expect(sql004).toContain("'ia-aplicada-docencia-digital'");
    expect(sql004).toContain("'docente@frateli.edu'");
    expect(sql004).toContain("'estudiante@frateli.edu'");
    expect(sql004).toContain("'wcag-contrast-simulator'");
    expect(sql004).toContain("'prompt-builder-minigame'");
    expect(sql004).toContain("INSERT INTO course_teachers");
    expect(sql004).toContain("INSERT INTO enrollments");
    expect(sql004).toContain("support_md_es");
    expect(sql004).toContain("visual_aids_json");
    expect(sql004).toContain("'practice'");
    expect(sql004).toContain("'graded'");

    // Embedded HTML simulator & minigame must not load external scripts/CDNs
    const htmlMatches = [
      ...sql004.matchAll(/\$HTML_(?:SIM|GAME)\$([\s\S]*?)\$HTML_(?:SIM|GAME)\$/g),
    ].map((m) => m[1]);
    expect(htmlMatches).toHaveLength(2);
    for (const html of htmlMatches) {
      expect(html).not.toMatch(/https?:\/\//i);
    }
  });

  it("Dockerfile and Dockerfile.worker do not declare AUTH0_* secrets as build ARGs", () => {
    expect(dockerfile).not.toMatch(/ARG\s+AUTH0_/i);
    expect(dockerfileWorker).not.toMatch(/ARG\s+AUTH0_/i);
  });
});

describe("migrate-lib split, esbuild bundle hygiene & seed() behavioral idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("imports seed.ts without side effects and keeps CLI entrypoint isolated in migrate.ts", async () => {
    expect(callsDuringSeedImport).toBe(0);

    const migrateLibTs = fs.readFileSync(path.join(rootDir, "src/db/migrate-lib.ts"), "utf8");
    const migrateTs = fs.readFileSync(path.join(rootDir, "src/db/migrate.ts"), "utf8");
    const seedTs = fs.readFileSync(path.join(rootDir, "src/db/seed.ts"), "utf8");

    expect(migrateLibTs).toContain("export async function runMigrations");
    expect(migrateLibTs).toContain("export async function bootstrapSuperadminIfNeeded");
    expect(migrateLibTs).not.toMatch(/require\.main/);
    expect(migrateLibTs).not.toMatch(/process\.exit/);

    expect(migrateTs).toContain('./migrate-lib');
    expect(migrateTs).toContain("if (require.main === module)");

    expect(seedTs).toContain('./migrate-lib');
    expect(seedTs).not.toMatch(/from\s+["']\.\/migrate["']/);
    expect(seedTs).toContain("ON CONFLICT (slug) DO NOTHING");
    expect(seedTs).not.toMatch(/ON\s+CONFLICT\s*\(\s*slug\s*\)\s*DO\s+UPDATE/i);
    expect(seedTs).toContain("SELECT id FROM courses WHERE slug = 'fundamentos-diseno-accesible'");
    expect(seedTs).toContain("if (require.main === module)");

    const bundled = await esbuild.build({
      entryPoints: [path.join(rootDir, "src/db/seed.ts")],
      bundle: true,
      write: false,
      platform: "node",
      target: "node22",
      external: ["@node-rs/argon2", "pg-native"],
    });
    const bundleText = bundled.outputFiles[0]?.text ?? "";
    expect(bundleText).not.toContain("[migrate] Done");
    expect(bundleText).not.toContain("[migrate] Failed:");
    expect(bundleText).toContain("[seed] Demo users and course seeded.");
  });

  it("seed() inserts fresh course and binds $3 (adminId) as assigned_by in course_teachers", async () => {
    const adminId = "11111111-1111-4111-8111-111111111111";
    const teacherId = "22222222-2222-4222-8222-222222222222";
    const studentId = "33333333-3333-4333-8333-333333333333";
    const courseId = "44444444-4444-4444-8444-444444444444";
    const moduleId = "55555555-5555-4555-8555-555555555555";

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: adminId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: teacherId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: studentId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: courseId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ id: moduleId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await seed();

    expect(mockRunMigrations).toHaveBeenCalledTimes(1);
    const ctCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("INSERT INTO course_teachers")
    );
    expect(ctCall).toBeDefined();
    expect(String(ctCall?.[0])).toContain("$3");
    expect(ctCall?.[1]).toEqual([courseId, teacherId, adminId]);
    expect(ctCall?.[1]?.[2]).toBe(adminId);
    expect(ctCall?.[1]?.[2]).not.toBe(courseId);
  });

  it("seed() falls back to SELECT id on course slug conflict and still binds adminId in course_teachers", async () => {
    const adminId = "11111111-1111-4111-8111-111111111111";
    const teacherId = "22222222-2222-4222-8222-222222222222";
    const studentId = "33333333-3333-4333-8333-333333333333";
    const existingCourseId = "99999999-9999-4999-8999-999999999999";
    const existingModuleId = "66666666-6666-4666-8666-666666666666";
    const existingLessonId = "77777777-7777-4777-8777-777777777777";

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: adminId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: teacherId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: studentId }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // ON CONFLICT (slug) DO NOTHING
      .mockResolvedValueOnce({ rows: [{ id: existingCourseId }], rowCount: 1 }) // SELECT fallback
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // course_teachers
      .mockResolvedValueOnce({ rows: [{ id: existingModuleId }], rowCount: 1 }) // existingMod
      .mockResolvedValueOnce({ rows: [{ id: existingLessonId }], rowCount: 1 }) // existingLesson
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // enrollments

    await expect(seed()).resolves.toBeUndefined();

    const selectCourseCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("SELECT id FROM courses WHERE slug = 'fundamentos-diseno-accesible'")
    );
    expect(selectCourseCall).toBeDefined();

    const ctCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("INSERT INTO course_teachers")
    );
    expect(ctCall?.[1]).toEqual([existingCourseId, teacherId, adminId]);
  });
});

