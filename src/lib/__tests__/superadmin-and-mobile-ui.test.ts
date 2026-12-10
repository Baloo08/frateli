import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockQuery = vi.fn();
const mockWithTransaction = vi.fn();
const mockRequireApiRole = vi.fn();
const mockLogAudit = vi.fn();
const mockInvalidateRbac = vi.fn();
const mockRunMigrations = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  withTransaction: (fn: (client: { query: typeof mockQuery }) => Promise<unknown>) =>
    mockWithTransaction(fn),
}));

vi.mock("@/lib/auth", () => ({
  requireApiRole: (...args: unknown[]) => mockRequireApiRole(...args),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: (...args: unknown[]) => mockLogAudit(...args),
}));

vi.mock("@/lib/redis", () => ({
  invalidateUserRbacCache: (...args: unknown[]) => mockInvalidateRbac(...args),
}));

vi.mock("@/db/migrate-lib", () => ({
  runMigrations: () => mockRunMigrations(),
}));

describe("Superadmin provisioning, SVG icons & mobile thumb-zone UX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRunMigrations.mockResolvedValue(undefined);
    mockLogAudit.mockResolvedValue(undefined);
    mockInvalidateRbac.mockResolvedValue(undefined);
    mockWithTransaction.mockImplementation(async (fn: (client: { query: typeof mockQuery }) => Promise<unknown>) =>
      fn({ query: mockQuery })
    );
  });

  it("createOrPromoteSuperadmin creates a new superadmin when email does not exist", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ id: "sa-1" }], rowCount: 1 });

    const { createOrPromoteSuperadmin } = await import("@/db/create-superadmin");
    const res = await createOrPromoteSuperadmin({
      email: "owner@frateli.edu",
      password: "StrongPassword2026!",
      fullName: "Dueño Frateli",
    });

    expect(res).toEqual({ id: "sa-1", email: "owner@frateli.edu", action: "created" });
    expect(mockRunMigrations).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("POST /api/admin/superadmins enforces superadmin RBAC and promotes existing user", async () => {
    mockRequireApiRole.mockResolvedValueOnce({
      user: { id: "admin-0", role: "superadmin", email: "admin@frateli.edu" },
    });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "u-9", role: "student" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const { POST } = await import("@/app/api/admin/superadmins/route");
    const req = new Request("http://localhost/api/admin/superadmins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "mi-correo@gmail.com" }),
    }) as unknown as NextRequest;

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ id: "u-9", email: "mi-correo@gmail.com", action: "promoted" });
    expect(mockInvalidateRbac).toHaveBeenCalledWith("u-9");
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
  });

  it("AppShell, NousIcons, and globals.css implement SVG icons and 48px mobile thumb-zone navigation", () => {
    const root = process.cwd();
    const iconsSrc = fs.readFileSync(path.join(root, "src/components/NousIcons.tsx"), "utf8");
    const shellSrc = fs.readFileSync(path.join(root, "src/components/AppShell.tsx"), "utf8");
    const cssSrc = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");

    expect(iconsSrc).toContain("<svg");
    expect(iconsSrc).toContain("lucide-react");
    expect(shellSrc).toContain("FrateliEmblem");
    expect(shellSrc).toContain("mobile-bottom-nav");
    expect(cssSrc).toContain(".mobile-bottom-nav");
    expect(cssSrc).toContain("min-height: 48px;");
  });
});
