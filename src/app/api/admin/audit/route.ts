import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { parseAuditDateBound } from "@/lib/audit-filters";

const querySchema = z.object({
  portal: z.enum(["admin", "teach", "learn", "studio", "system"]).optional(),
  action: z.string().trim().max(120).optional(),
  actor: z.string().trim().max(120).optional(),
  resourceType: z.string().trim().max(80).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  requestId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  format: z.enum(["json", "csv"]).default("json"),
  download: z.enum(["0", "1", "true", "false"]).optional(),
});

function sanitizeCsvCell(raw: unknown): string {
  const str =
    raw === null || raw === undefined
      ? ""
      : typeof raw === "string"
      ? raw
      : JSON.stringify(raw);
  const neutralized = /^[=+\-@\t\r\n]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(["superadmin"]);
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    portal: sp.get("portal") || undefined,
    action: sp.get("action") || undefined,
    actor: sp.get("actor") || undefined,
    resourceType: sp.get("resourceType") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    requestId: sp.get("requestId") || undefined,
    limit: sp.get("limit") || 100,
    format: sp.get("format") || "json",
    download: sp.get("download") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid audit filter parameters" }, { status: 400 });
  }

  const d = parsed.data;
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (d.portal) {
    params.push(d.portal);
    conditions.push(`a.portal_context = $${params.length}`);
  }
  if (d.action) {
    params.push(`%${d.action}%`);
    conditions.push(`a.action ILIKE $${params.length}`);
  }
  if (d.resourceType) {
    params.push(d.resourceType);
    conditions.push(`a.resource_type = $${params.length}`);
  }
  if (d.actor) {
    if (z.string().uuid().safeParse(d.actor).success) {
      params.push(d.actor);
      conditions.push(`a.actor_id = $${params.length}`);
    } else {
      params.push(`%${d.actor}%`);
      conditions.push(`u.email::text ILIKE $${params.length}`);
    }
  }
  if (d.from) {
    const fromDate = parseAuditDateBound(d.from, "from");
    if (!fromDate) {
      return NextResponse.json({ error: "Invalid from date" }, { status: 400 });
    }
    params.push(fromDate.toISOString());
    conditions.push(`a.created_at >= $${params.length}`);
  }
  if (d.to) {
    const toDate = parseAuditDateBound(d.to, "to");
    if (!toDate) {
      return NextResponse.json({ error: "Invalid to date" }, { status: 400 });
    }
    params.push(toDate.toISOString());
    conditions.push(`a.created_at <= $${params.length}`);
  }
  if (d.requestId) {
    params.push(d.requestId);
    conditions.push(`a.request_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(d.limit);

  const res = await query<{
    id: string;
    event_id: string;
    actor_id: string | null;
    actor_role: string | null;
    actor_email: string | null;
    portal_context: string;
    action: string;
    resource_type: string;
    resource_id: string;
    reason: string | null;
    before_state: unknown;
    after_state: unknown;
    metadata: unknown;
    ip_address: string | null;
    request_id: string | null;
    created_at: Date | string;
  }>(
    `SELECT a.id::text, a.event_id, a.actor_id, a.actor_role, u.email AS actor_email,
            a.portal_context, a.action, a.resource_type, a.resource_id, a.reason,
            a.before_state, a.after_state, a.metadata, a.ip_address::text,
            a.request_id::text, a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     ${whereClause}
     ORDER BY a.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  if (d.format === "csv") {
    const headers = [
      "id",
      "event_id",
      "created_at",
      "portal_context",
      "action",
      "actor_email",
      "actor_role",
      "resource_type",
      "resource_id",
      "reason",
      "before_state",
      "after_state",
      "metadata",
      "ip_address",
      "request_id",
    ];
    const lines = [headers.join(",")];
    for (const row of res.rows) {
      lines.push(
        [
          sanitizeCsvCell(row.id),
          sanitizeCsvCell(row.event_id),
          sanitizeCsvCell(
            row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
          ),
          sanitizeCsvCell(row.portal_context),
          sanitizeCsvCell(row.action),
          sanitizeCsvCell(row.actor_email),
          sanitizeCsvCell(row.actor_role),
          sanitizeCsvCell(row.resource_type),
          sanitizeCsvCell(row.resource_id),
          sanitizeCsvCell(row.reason),
          sanitizeCsvCell(row.before_state),
          sanitizeCsvCell(row.after_state),
          sanitizeCsvCell(row.metadata),
          sanitizeCsvCell(row.ip_address),
          sanitizeCsvCell(row.request_id),
        ].join(",")
      );
    }

    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="frateli-audit-logs.csv"',
      },
    });
  }

  const bodyJson = { ok: true, logs: res.rows };
  if (d.download === "1" || d.download === "true") {
    return new NextResponse(JSON.stringify(bodyJson, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": 'attachment; filename="frateli-audit-logs.json"',
      },
    });
  }

  return NextResponse.json(bodyJson);
}
