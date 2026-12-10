"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  formatDateTime,
  translatePortal,
  type Locale,
} from "@/i18n/format";

export interface AuditLogRow {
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
  created_at: string;
}

export function AdminAuditClient({
  logs,
  locale,
  timeZone = "UTC",
  filters,
}: {
  logs: AuditLogRow[];
  locale: Locale;
  timeZone?: string;
  filters: {
    portal: string;
    action: string;
    actor: string;
    from: string;
    to: string;
  };
}) {
  const isEs = locale === "es";
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedRow, setSelectedRow] = useState<AuditLogRow | null>(null);

  const exportParams = new URLSearchParams();
  if (filters.portal) exportParams.set("portal", filters.portal);
  if (filters.action) exportParams.set("action", filters.action);
  if (filters.actor) exportParams.set("actor", filters.actor);
  if (filters.from) exportParams.set("from", filters.from);
  if (filters.to) exportParams.set("to", filters.to);
  exportParams.set("limit", "1000");

  const csvHref = `/api/admin/audit?${exportParams.toString()}&format=csv`;
  const jsonHref = `/api/admin/audit?${exportParams.toString()}&format=json&download=1`;

  function openInspect(row: AuditLogRow) {
    setSelectedRow(row);
    dialogRef.current?.showModal();
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0 }}>
              {isEs ? "Bitácora de Auditoría Inmutable" : "Immutable Audit Log"}
            </h1>
            <p className="prose" style={{ margin: "6px 0 0", color: "var(--text-secondary)" }}>
              {isEs
                ? "Eventos protegidos contra edición o borrado en PostgreSQL."
                : "Events protected against modification or deletion in PostgreSQL."}
            </p>
          </div>
          <div className="row">
            <a href={csvHref} className="btn">
              {isEs ? "Exportar CSV" : "Export CSV"}
            </a>
            <a href={jsonHref} className="btn">
              {isEs ? "Exportar JSON" : "Export JSON"}
            </a>
          </div>
        </div>

        <form method="GET" action="/admin/audit" className="grid-3">
          <div className="field">
            <label htmlFor="audit-portal">{isEs ? "Portal" : "Portal"}</label>
            <select id="audit-portal" name="portal" defaultValue={filters.portal}>
              <option value="">{isEs ? "Todos" : "All"}</option>
              <option value="admin">{translatePortal("admin", locale)}</option>
              <option value="teach">{translatePortal("teach", locale)}</option>
              <option value="learn">{translatePortal("learn", locale)}</option>
              <option value="studio">{translatePortal("studio", locale)}</option>
              <option value="system">{translatePortal("system", locale)}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-action">{isEs ? "Acción" : "Action"}</label>
            <input
              id="audit-action"
              name="action"
              defaultValue={filters.action}
              placeholder="user.status_changed"
            />
          </div>
          <div className="field">
            <label htmlFor="audit-actor">{isEs ? "Actor (correo)" : "Actor (email)"}</label>
            <input
              id="audit-actor"
              name="actor"
              defaultValue={filters.actor}
              placeholder="admin@frateli.edu"
            />
          </div>
          <div className="field">
            <label htmlFor="audit-from">{isEs ? "Desde" : "From"}</label>
            <input id="audit-from" name="from" type="date" defaultValue={filters.from} />
          </div>
          <div className="field">
            <label htmlFor="audit-to">{isEs ? "Hasta" : "To"}</label>
            <input id="audit-to" name="to" type="date" defaultValue={filters.to} />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "14px", gap: "8px", flexWrap: "wrap" }}>
            <button type="submit" className="btn btn-primary">
              {isEs ? "Filtrar" : "Filter"}
            </button>
            <Link href="/admin/audit" className="btn">
              {isEs ? "Limpiar" : "Clear"}
            </Link>
          </div>
        </form>
      </section>

      <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="audit-cap">
        <table>
          <caption id="audit-cap">{isEs ? "Registros de auditoría" : "Audit entries"}</caption>
          <thead>
            <tr>
              <th scope="col">{isEs ? "Fecha" : "Timestamp"}</th>
              <th scope="col">{isEs ? "Portal" : "Portal"}</th>
              <th scope="col">{isEs ? "Acción" : "Action"}</th>
              <th scope="col">{isEs ? "Actor" : "Actor"}</th>
              <th scope="col">{isEs ? "Motivo" : "Reason"}</th>
              <th scope="col">{isEs ? "Detalle" : "Inspect"}</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((row) => (
              <tr key={row.id}>
                <td>{formatDateTime(row.created_at, locale, timeZone)}</td>
                <td>
                  <span className="badge">{translatePortal(row.portal_context, locale)}</span>
                </td>
                <td>
                  <code>{row.action}</code>
                </td>
                <td>{row.actor_email || translatePortal("system", locale)}</td>
                <td>{row.reason || row.resource_id}</td>
                <td>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => openInspect(row)}
                  >
                    {isEs ? "Ver diff" : "Inspect"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog ref={dialogRef} aria-labelledby="audit-diff-title">
        <div className="stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 id="audit-diff-title" style={{ margin: 0 }}>
              {isEs ? "Detalle de evento de auditoría" : "Audit Event Details"}
            </h2>
            <button type="button" className="btn" onClick={() => dialogRef.current?.close()}>
              {isEs ? "Cerrar" : "Close"}
            </button>
          </div>
          {selectedRow && (
            <div className="stack">
              <p style={{ margin: 0 }}>
                <strong>{isEs ? "Acción:" : "Action:"}</strong> <code>{selectedRow.action}</code>
              </p>
              <p style={{ margin: 0 }}>
                <strong>{isEs ? "Recurso:" : "Resource:"}</strong>{" "}
                <code>
                  {selectedRow.resource_type} / {selectedRow.resource_id}
                </code>
              </p>
              {selectedRow.reason && (
                <p style={{ margin: 0 }}>
                  <strong>{isEs ? "Motivo:" : "Reason:"}</strong> {selectedRow.reason}
                </p>
              )}
              <p className="hint" style={{ margin: 0 }}>
                IP: {selectedRow.ip_address || "—"} · Request ID: {selectedRow.request_id || "—"}
              </p>
              <div className="grid-2">
                <div>
                  <h3 style={{ marginTop: 0 }}>{isEs ? "Estado anterior" : "Before state"}</h3>
                  <pre
                    style={{
                      overflow: "auto",
                      fontSize: "0.875rem",
                      background: "var(--bg-muted)",
                      padding: "12px",
                      borderRadius: "8px",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {JSON.stringify(selectedRow.before_state ?? null, null, 2)}
                  </pre>
                </div>
                <div>
                  <h3 style={{ marginTop: 0 }}>{isEs ? "Estado posterior" : "After state"}</h3>
                  <pre
                    style={{
                      overflow: "auto",
                      fontSize: "0.875rem",
                      background: "var(--bg-muted)",
                      padding: "12px",
                      borderRadius: "8px",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {JSON.stringify(selectedRow.after_state ?? null, null, 2)}
                  </pre>
                </div>
              </div>
              {selectedRow.metadata !== null && selectedRow.metadata !== undefined && (
                <div>
                  <h3 style={{ marginTop: 0 }}>Metadata</h3>
                  <pre
                    style={{
                      overflow: "auto",
                      fontSize: "0.875rem",
                      background: "var(--bg-muted)",
                      padding: "12px",
                      borderRadius: "8px",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {JSON.stringify(selectedRow.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
