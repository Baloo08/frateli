import { query } from "../lib/db";
import { hashPassword } from "../lib/crypto";
import { runMigrations } from "./migrate-lib";

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefixed = process.argv.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

export async function createOrPromoteSuperadmin(input?: {
  email?: string;
  password?: string;
  fullName?: string;
}) {
  await runMigrations();

  const rawEmail =
    input?.email ??
    getArg("--email") ??
    process.env.SUPERADMIN_EMAIL ??
    process.env.BOOTSTRAP_ADMIN_EMAIL ??
    "superadmin@frateli.edu";

  const rawPassword =
    input?.password ??
    getArg("--password") ??
    process.env.SUPERADMIN_PASSWORD ??
    process.env.BOOTSTRAP_ADMIN_PASSWORD;

  const fullName =
    (
      input?.fullName ??
      getArg("--name") ??
      process.env.SUPERADMIN_NAME ??
      process.env.BOOTSTRAP_ADMIN_NAME ??
      "Superadmin Frateli"
    ).trim() || "Superadmin Frateli";

  const email = rawEmail.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("A valid --email (or SUPERADMIN_EMAIL) is required.");
  }

  const existing = await query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1 LIMIT 1`,
    [email]
  );

  if (existing.rows[0]) {
    if (rawPassword && rawPassword.length >= 8) {
      const passwordHash = await hashPassword(rawPassword);
      await query(
        `UPDATE users
         SET role = 'superadmin',
             status = 'active',
             video_editor_enabled = true,
             password_hash = $2,
             full_name = COALESCE(NULLIF($3, ''), full_name),
             updated_at = now()
         WHERE id = $1`,
        [existing.rows[0].id, passwordHash, fullName]
      );
    } else {
      await query(
        `UPDATE users
         SET role = 'superadmin',
             status = 'active',
             video_editor_enabled = true,
             updated_at = now()
         WHERE id = $1`,
        [existing.rows[0].id]
      );
    }
    console.log(`[superadmin] Promoted existing account to superadmin: ${email}`);
    return { id: existing.rows[0].id, email, action: "promoted" as const };
  }

  if (!rawPassword || rawPassword.length < 8) {
    throw new Error(
      "A password of at least 8 characters (--password or SUPERADMIN_PASSWORD) is required when creating a new superadmin."
    );
  }

  const passwordHash = await hashPassword(rawPassword);
  const inserted = await query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled)
     VALUES ($1, $2, $3, 'superadmin', 'active', 'es', true)
     RETURNING id`,
    [email, passwordHash, fullName]
  );

  console.log(`[superadmin] Created new superadmin account: ${email}`);
  return { id: inserted.rows[0].id, email, action: "created" as const };
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes("create-superadmin");

if (isMain) {
  createOrPromoteSuperadmin()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[superadmin] Failed:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
