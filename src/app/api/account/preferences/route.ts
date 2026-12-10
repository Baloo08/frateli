import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { invalidateUserRbacCache } from "@/lib/redis";

const preferencesSchema = z.object({
  preferredLocale: z.enum(["es", "en"]),
  keyboardShortcutsMode: z.enum(["single_key", "modifier_only", "disabled"]),
  timeZone: z.string().trim().min(1).max(64),
});

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const res = await query<{
    preferred_locale: "es" | "en";
    keyboard_shortcuts_mode: "single_key" | "modifier_only" | "disabled";
    time_zone: string;
  }>(
    `SELECT preferred_locale, keyboard_shortcuts_mode, time_zone
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [user.id]
  );

  const row = res.rows[0];
  return NextResponse.json({
    ok: true,
    preferences: {
      preferredLocale: row?.preferred_locale ?? user.preferredLocale,
      keyboardShortcutsMode:
        row?.keyboard_shortcuts_mode ?? user.keyboardShortcutsMode ?? "single_key",
      timeZone: row?.time_zone ?? user.timeZone ?? "UTC",
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth();
  if ("response" in auth) return auth.response;
  const user = auth.user;

  const body = await req.json().catch(() => null);
  const parsed = preferencesSchema.safeParse(body);
  if (!parsed.success || !isValidTimeZone(parsed.data.timeZone)) {
    return NextResponse.json({ error: "Invalid preferences payload" }, { status: 400 });
  }

  const d = parsed.data;

  await query(
    `UPDATE users
     SET preferred_locale = $2,
         keyboard_shortcuts_mode = $3,
         time_zone = $4
     WHERE id = $1`,
    [user.id, d.preferredLocale, d.keyboardShortcutsMode, d.timeZone]
  );

  await invalidateUserRbacCache(user.id);

  await logAudit({
    actorId: user.id,
    actorRole: user.role,
    portalContext:
      user.role === "superadmin" ? "admin" : user.role === "teacher" ? "teach" : "learn",
    action: "user.preferences_updated",
    resourceType: "user",
    resourceId: user.id,
    afterState: {
      preferredLocale: d.preferredLocale,
      keyboardShortcutsMode: d.keyboardShortcutsMode,
      timeZone: d.timeZone,
    },
  });

  const res = NextResponse.json({
    ok: true,
    preferences: d,
  });
  res.cookies.set("frateli_locale", d.preferredLocale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  return res;
}
