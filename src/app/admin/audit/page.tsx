import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { query } from "@/lib/db";
import { AppShell } from "@/components/AppShell";
import { AdminAuditClient } from "@/components/AdminAuditClient";
import { parseAuditDateBound } from "@/lib/audit-filters";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = getMessages(locale);
  return { title: m.admin.audit };
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    portal?: string;
    action?: string;
    actor?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const user = await requireRole(["superadmin"]);
  const locale = await getLocale(user.preferredLocale);
  const isEs = locale === "es";
  const sp = await searchParams;

  const portal =
    sp.portal && ["admin", "teach", "learn", "studio", "system"].includes(sp.portal)
      ? sp.portal
      : "";
  const action = sp.action?.trim() || "";
  const actor = sp.actor?.trim() || "";
  const from = sp.from?.trim() || "";
  const to = sp.to?.trim() || "";

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (portal) {
    params.push(portal);
    conditions.push(`a.portal_context = $${params.length}`);
  }
  if (action) {
    params.push(`%${action}%`);
    conditions.push(`a.action ILIKE $${params.length}`);
  }
  if (actor) {
    params.push(`%${actor}%`);
    conditions.push(`u.email::text ILIKE $${params.length}`);
  }
  if (from) {
    const d = parseAuditDateBound(from, "from");
    if (d) {
      params.push(d.toISOString());
      conditions.push(`a.created_at >= $${params.length}`);
    }
  }
  if (to) {
    const d = parseAuditDateBound(to, "to");
    if (d) {
      params.push(d.toISOString());
      conditions.push(`a.created_at <= $${params.length}`);
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const logsRes = await query<{
    id: string;
    event_id: string;
    portal_context: string;
    action: string;
    resource_type: string;
    resource_id: string;
    reason: string | null;
    actor_email: string | null;
    actor_role: string | null;
    before_state: unknown;
    after_state: unknown;
    metadata: unknown;
    ip_address: string | null;
    request_id: string | null;
    created_at: Date;
  }>(
    `SELECT a.id::text, a.event_id, a.portal_context, a.action, a.resource_type, a.resource_id,
            a.reason, u.email AS actor_email, a.actor_role,
            a.before_state, a.after_state, a.metadata,
            a.ip_address::text, a.request_id::text, a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     ${whereClause}
     ORDER BY a.created_at DESC
     LIMIT 100`,
    params
  );

  return (
    <AppShell user={user} locale={locale} activePortal="admin">
      <div className="stack">
        <div className="row">
          <Link href="/admin" className="btn">
            ← {isEs ? "Volver a Admin" : "Back to Admin"}
          </Link>
        </div>
        <AdminAuditClient
          logs={logsRes.rows.map((r) => ({
            ...r,
            created_at: r.created_at.toISOString(),
          }))}
          locale={locale}
          timeZone={user.timeZone ?? "UTC"}
          filters={{ portal, action, actor, from, to }}
        />
      </div>
    </AppShell>
  );
}
