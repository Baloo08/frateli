"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  formatDateTime,
  formatNumber,
  translateStatus,
  type Locale,
} from "@/i18n/format";
import type { AiProviderStatus } from "@/lib/ai";
import type { InteractiveResourceRecord } from "@/lib/interactive-resources";
import { InteractiveResourceBuilder } from "./InteractiveResourceBuilder";

interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
}

interface VideoJobRow {
  id: string;
  video_asset_id: string;
  bullmq_job_id: string | null;
  job_type: string;
  status: string;
  progress_pct: number;
  attempts: number;
  error_message: string | null;
  created_at: string;
  project_title: string | null;
  owner_email: string | null;
}

interface TeacherQuotaRow {
  id: string;
  full_name: string;
  email: string;
  storage_quota_bytes: string;
  used_bytes: string;
}

export function AdminResourcesClient({
  locale,
  timeZone = "UTC",
  storageDriver,
  initialAiStatus,
  smtpConfigured,
  smtpUser,
  smtpDailyUsed = 0,
  smtpDailyLimit = 450,
  googleOAuthConfigured,
  googleConnected,
  googleStatusParam,
  interactiveResources = [],
  courses = [],
  lessons = [],
  initialVideoJobs = [],
  teacherQuotas = [],
}: {
  locale: Locale;
  timeZone?: string;
  storageDriver: "local" | "s3";
  initialAiStatus: AiProviderStatus;
  smtpConfigured: boolean;
  smtpUser: string | null;
  smtpDailyUsed?: number;
  smtpDailyLimit?: number;
  googleOAuthConfigured: boolean;
  googleConnected: {
    accountEmail: string;
    rootFolderId: string | null;
    rootFolderName: string | null;
  } | null;
  googleStatusParam: string | null;
  interactiveResources?: InteractiveResourceRecord[];
  courses?: { id: string; title_es: string; title_en: string }[];
  lessons?: { id: string; course_id?: string; title_es: string; title_en: string }[];
  initialVideoJobs?: VideoJobRow[];
  teacherQuotas?: TeacherQuotaRow[];
}) {
  const router = useRouter();
  const isEs = locale === "es";

  // BYOK Gemini state
  const [aiStatus, setAiStatus] = useState<AiProviderStatus>(initialAiStatus);
  const [geminiKey, setGeminiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [textModel, setTextModel] = useState(initialAiStatus.textModel || "gemini-3.8-flash");
  const [imageModel, setImageModel] = useState(initialAiStatus.imageModel || "gemini-nano-banana-2.1");
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);

  // SMTP & Drive state
  const [testEmail, setTestEmail] = useState("");
  const [smtpResult, setSmtpResult] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveItem[]>([]);
  const [driveMsg, setDriveMsg] = useState<string | null>(null);

  // Video jobs state
  const [videoJobs, setVideoJobs] = useState<VideoJobRow[]>(initialVideoJobs);
  const [jobFeedback, setJobFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveByokKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setAiFeedback(null);
    try {
      const res = await fetch("/api/admin/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          apiKey: geminiKey || undefined,
          textModel,
          imageModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiFeedback(`Error: ${data.error}`);
        return;
      }
      setAiStatus(data.status);
      setGeminiKey("");
      setAiFeedback(
        isEs
          ? "Clave Gemini BYOK cifrada y guardada correctamente en PostgreSQL."
          : "BYOK Gemini key encrypted and saved in PostgreSQL."
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function testByokKey() {
    setBusy(true);
    setAiFeedback(null);
    try {
      const res = await fetch("/api/admin/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test",
          apiKey: geminiKey || undefined,
          textModel,
          imageModel,
        }),
      });
      const data = await res.json();
      setAiFeedback(
        data.ok
          ? isEs
            ? `Conexión Gemini OK (${data.model}: ${data.reply})`
            : `Gemini connection OK (${data.model}: ${data.reply})`
          : isEs
          ? `Error Gemini: ${data.error}`
          : `Gemini error: ${data.error}`
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeByokKey() {
    setBusy(true);
    setAiFeedback(null);
    try {
      const res = await fetch("/api/admin/ai-settings", { method: "DELETE" });
      const data = await res.json();
      if (res.ok) {
        setAiStatus(data.status);
        setAiFeedback(isEs ? "Clave BYOK eliminada." : "BYOK key removed.");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendSmtpTest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSmtpResult(null);
    try {
      const res = await fetch("/api/admin/smtp-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toEmail: testEmail }),
      });
      const data = await res.json();
      setSmtpResult(data.ok ? `OK (${data.messageId})` : `Error: ${data.error}`);
    } finally {
      setBusy(false);
    }
  }

  async function loadDriveFolders() {
    setBusy(true);
    setDriveMsg(null);
    try {
      const res = await fetch("/api/integrations/google/drive");
      const data = await res.json();
      setDriveFiles(data.files || []);
      if (data.error) setDriveMsg(data.error);
    } finally {
      setBusy(false);
    }
  }

  async function selectRootFolder(folderId: string, folderName: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/integrations/google/drive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_root_folder", folderId, folderName }),
      });
      if (res.ok) {
        setDriveMsg(isEs ? `Carpeta raíz fijada: ${folderName}` : `Root folder saved: ${folderName}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVideoJobAction(jobId: string, action: "retry" | "cancel") {
    setBusy(true);
    setJobFeedback(null);
    try {
      const res = await fetch("/api/admin/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setJobFeedback(data.error || (isEs ? "Error al actualizar tarea." : "Failed to update video job."));
        return;
      }
      const listRes = await fetch("/api/admin/video-jobs");
      if (listRes.ok) {
        const listData = await listRes.json();
        setVideoJobs(listData.jobs || []);
      }
      setJobFeedback(
        action === "retry"
          ? isEs
            ? "Tarea reencolada en BullMQ."
            : "Job re-queued in BullMQ."
          : isEs
          ? "Tarea cancelada."
          : "Job canceled."
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const smtpPct = smtpDailyLimit > 0 ? Math.round((smtpDailyUsed / smtpDailyLimit) * 100) : 0;

  return (
    <div className="stack">
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{isEs ? "Recursos, IA BYOK (Gemini), Google Workspace y SMTP" : "Resources, BYOK AI (Gemini), Google Workspace & SMTP"}</h1>
        <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
          {isEs
            ? "Configura proveedores de IA, vincula Google Drive y supervisa el envío de correos y procesamiento de video."
            : "Configure AI providers, connect Google Drive, and monitor email delivery and video processing."}
        </p>
        {googleStatusParam === "connected" && (
          <div className="alert alert-success">
            {isEs ? "Cuenta de Google conectada correctamente." : "Google account connected successfully."}
          </div>
        )}
        {googleStatusParam === "missing_env" && (
          <div className="alert alert-error" role="alert">
            {isEs
              ? "Faltan GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en EasyPanel."
              : "Missing GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in EasyPanel."}
          </div>
        )}
      </section>

      {/* BYOK Gemini API Card */}
      <section className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>{isEs ? "Gemini API — Configuración BYOK (Superadmin)" : "Gemini API — BYOK Configuration (Superadmin)"}</h2>
          <span className={`badge ${aiStatus.configured ? "badge-success" : "badge-warning"}`}>
            {aiStatus.configured
              ? `${aiStatus.source.toUpperCase()} (${aiStatus.keyHint})`
              : isEs
              ? "Sin clave configurada"
              : "Not configured"}
          </span>
        </div>
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>
          {isEs
            ? "Ingresa tu propia API Key de Google AI Studio (Gemini). Se cifra con AES-256-GCM en PostgreSQL y habilita la generación de textos de apoyo estilo Napkin, diagramas, simulaciones HTML e ítems de práctica."
            : "Enter your own Google AI Studio (Gemini) API Key. It is encrypted with AES-256-GCM in PostgreSQL and powers Napkin-style study guides, diagrams, HTML simulations, and practice items."}
        </p>

        <form onSubmit={saveByokKey} className="grid-3">
          <div className="field">
            <label htmlFor="byok-key">{isEs ? "Gemini API Key (BYOK)" : "Gemini API Key (BYOK)"}</label>
            <div className="row" style={{ alignItems: "stretch" }}>
              <input
                id="byok-key"
                type={showKey ? "text" : "password"}
                autoComplete="off"
                placeholder={
                  aiStatus.keyHint
                    ? `${aiStatus.keyHint} ${isEs ? "(dejar vacío para mantener)" : "(leave blank to keep current)"}`
                    : "AIza..."
                }
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                style={{ flex: "1 1 180px", minWidth: 0 }}
              />
              <button type="button" className="btn" aria-pressed={showKey} onClick={() => setShowKey((s) => !s)}>
                {showKey ? (isEs ? "Ocultar" : "Hide") : isEs ? "Ver" : "Show"}
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="byok-text">{isEs ? "Modelo de Texto / Video" : "Text / Video Model"}</label>
            <select id="byok-text" value={textModel} onChange={(e) => setTextModel(e.target.value)}>
              <option value="gemini-3.8-flash">
                gemini-3.8-flash ({isEs ? "Recomendado" : "Recommended"})
              </option>
              <option value="gemini-4-argon">
                gemini-4-argon ({isEs ? "Máxima calidad" : "Highest quality"})
              </option>
              <option value="gemini-3.5-flash-lite">
                gemini-3.5-flash-lite ({isEs ? "Ultra rápido" : "Ultra fast"})
              </option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="byok-img">{isEs ? "Modelo de Imágenes (Estilo Napkin)" : "Image Model (Napkin Style)"}</label>
            <select id="byok-img" value={imageModel} onChange={(e) => setImageModel(e.target.value)}>
              <option value="gemini-nano-banana-2.1">
                gemini-nano-banana-2.1 ({isEs ? "Recomendado" : "Recommended"})
              </option>
              <option value="gemini-3-pro-image">
                gemini-3-pro-image ({isEs ? "Alta fidelidad" : "High fidelity"})
              </option>
              <option value="gemini-3.1-flash-lite-image">
                gemini-3.1-flash-lite-image ({isEs ? "Rápido" : "Fast"})
              </option>
            </select>
          </div>

          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {isEs ? "Guardar clave BYOK" : "Save BYOK Key"}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={testByokKey}>
              {isEs ? "Probar conexión Gemini" : "Test Gemini Connection"}
            </button>
            {aiStatus.source === "byok" && (
              <button type="button" className="btn btn-danger" disabled={busy} onClick={removeByokKey}>
                {isEs ? "Eliminar clave BYOK" : "Remove BYOK Key"}
              </button>
            )}
          </div>
        </form>

        <div aria-live="polite">
          {aiFeedback && <div className="alert">{aiFeedback}</div>}
        </div>
      </section>

      <section className="grid-2">
        <div className="card stack">
          <h2>Google Drive / Docs / Slides / Sheets / Calendar</h2>
          <p style={{ color: "var(--text-secondary)" }}>
            {googleConnected
              ? `${isEs ? "Conectado como" : "Connected as"}: ${googleConnected.accountEmail}`
              : isEs
              ? "No hay cuenta de Google conectada aún."
              : "No Google account connected yet."}
          </p>
          {googleConnected?.rootFolderName && (
            <p className="badge badge-success">
              {isEs ? "Carpeta raíz:" : "Root folder:"} {googleConnected.rootFolderName}
            </p>
          )}
          <div className="row">
            <a href="/api/integrations/google/connect" className="btn btn-primary">
              {googleConnected
                ? isEs
                  ? "Reconectar cuenta Google"
                  : "Reconnect Google account"
                : isEs
                ? "Conectar cuenta Google"
                : "Connect Google account"}
            </a>
            {googleConnected && (
              <button type="button" className="btn" onClick={loadDriveFolders} disabled={busy}>
                {isEs ? "Explorar carpetas de Drive" : "Browse Drive folders"}
              </button>
            )}
          </div>
          {!googleOAuthConfigured && (
            <span className="hint">
              {isEs
                ? "Configura GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en EasyPanel."
                : "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in EasyPanel."}
            </span>
          )}
          {driveMsg && <div className="alert">{driveMsg}</div>}
          {driveFiles.length > 0 && (
            <ul style={{ paddingLeft: "18px", margin: 0 }} className="stack">
              {driveFiles.map((f) => (
                <li key={f.id} className="row" style={{ justifyContent: "space-between" }}>
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{f.name}</span>
                  {f.mimeType === "application/vnd.google-apps.folder" && (
                    <button
                      type="button"
                      className="btn"
                      style={{ minHeight: "44px", padding: "6px 12px" }}
                      onClick={() => selectRootFolder(f.id, f.name)}
                    >
                      {isEs ? "Usar como carpeta raíz" : "Set as root folder"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card stack">
          <h2>{isEs ? "Almacenamiento y Correo Google SMTP" : "Storage & Google SMTP Email"}</h2>
          <p>
            <strong>{isEs ? "Driver de almacenamiento:" : "Storage driver:"}</strong>{" "}
            <span className="badge badge-success">{storageDriver.toUpperCase()}</span>
          </p>
          <p>
            <strong>{isEs ? "Uso diario SMTP:" : "Daily SMTP usage:"}</strong>{" "}
            <span className={`badge ${smtpPct >= 80 ? "badge-warning" : "badge-success"}`}>
              {formatNumber(smtpDailyUsed, locale)} / {formatNumber(smtpDailyLimit, locale)} ({smtpPct}%)
            </span>
          </p>

          <hr style={{ border: "none", borderTop: "1px solid var(--border-subtle)" }} />

          <h3>{isEs ? "Prueba de correo Google SMTP" : "Google SMTP Email Test"}</h3>
          <p className="hint">
            {smtpConfigured
              ? `SMTP_USER: ${smtpUser}`
              : isEs
              ? "Configura SMTP_USER y SMTP_APP_PASSWORD en EasyPanel."
              : "Set SMTP_USER and SMTP_APP_PASSWORD in EasyPanel."}
          </p>
          <form onSubmit={sendSmtpTest} className="row">
            <div className="field" style={{ flex: "1 1 200px", minWidth: 0, marginBottom: 0 }}>
              <label htmlFor="smtp-test" className="visually-hidden">
                {isEs ? "Correo destino" : "Recipient email"}
              </label>
              <input
                id="smtp-test"
                type="email"
                required
                placeholder={isEs ? "tu-correo@ejemplo.com" : "you@example.com"}
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy || !smtpConfigured}>
              {isEs ? "Enviar prueba" : "Send test"}
            </button>
          </form>
          {smtpResult && <div className="alert">{smtpResult}</div>}
        </div>
      </section>

      {/* Interactive HTML Simulations & Minigames Library (R4) */}
      <InteractiveResourceBuilder
        locale={locale}
        mode="admin"
        aiConfigured={aiStatus.configured}
        initialResources={interactiveResources}
        courses={courses}
        lessons={lessons}
      />

      {/* Video Processing Queue Monitor */}
      <section className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>
            {isEs ? "Cola de procesamiento de video (FFmpeg / BullMQ)" : "Video Processing Queue (FFmpeg / BullMQ)"}
          </h2>
        </div>
        <div aria-live="polite">
          {jobFeedback && <div className="alert">{jobFeedback}</div>}
        </div>
        {videoJobs.length === 0 ? (
          <p className="hint">
            {isEs ? "No hay tareas de renderizado de video registradas." : "No video processing jobs recorded."}
          </p>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="vjobs-cap">
            <table>
              <caption id="vjobs-cap">{isEs ? "Tareas recientes de Video Studio" : "Recent Video Studio Jobs"}</caption>
              <thead>
                <tr>
                  <th scope="col">{isEs ? "Proyecto" : "Project"}</th>
                  <th scope="col">{isEs ? "Tipo" : "Type"}</th>
                  <th scope="col">{isEs ? "Estado" : "Status"}</th>
                  <th scope="col">{isEs ? "Progreso" : "Progress"}</th>
                  <th scope="col">{isEs ? "Fecha" : "Created"}</th>
                  <th scope="col">{isEs ? "Acciones" : "Actions"}</th>
                </tr>
              </thead>
              <tbody>
                {videoJobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <strong>{job.project_title || job.video_asset_id.slice(0, 8)}</strong>
                      {job.owner_email && <div className="hint">{job.owner_email}</div>}
                      {job.error_message && (
                        <div className="hint" style={{ color: "var(--danger)" }}>
                          {job.error_message}
                        </div>
                      )}
                    </td>
                    <td><code>{job.job_type}</code></td>
                    <td>
                      <span
                        className={`badge ${
                          job.status === "ready" || job.status === "completed"
                            ? "badge-success"
                            : job.status === "failed"
                            ? "badge-danger"
                            : "badge-warning"
                        }`}
                      >
                        {translateStatus(job.status, locale)}
                      </span>
                    </td>
                    <td>{job.progress_pct}%</td>
                    <td>{formatDateTime(job.created_at, locale, timeZone)}</td>
                    <td>
                      <div className="row">
                        {job.status === "failed" && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => handleVideoJobAction(job.id, "retry")}
                          >
                            {isEs ? "Reintentar" : "Retry"}
                          </button>
                        )}
                        {(job.status === "queued" || job.status === "active") && (
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={busy}
                            onClick={() => handleVideoJobAction(job.id, "cancel")}
                          >
                            {isEs ? "Cancelar" : "Cancel"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Teacher Storage Quotas */}
      {teacherQuotas.length > 0 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>
            {isEs ? "Cuotas de almacenamiento por docente" : "Teacher Storage Quotas"}
          </h2>
          <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="quotas-cap">
            <table>
              <caption id="quotas-cap">
                {isEs ? "Uso de almacenamiento de video" : "Video storage usage"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{isEs ? "Docente" : "Teacher"}</th>
                  <th scope="col">{isEs ? "Usado (MB)" : "Used (MB)"}</th>
                  <th scope="col">{isEs ? "Cuota (GB)" : "Quota (GB)"}</th>
                  <th scope="col">{isEs ? "Nivel" : "Level"}</th>
                </tr>
              </thead>
              <tbody>
                {teacherQuotas.map((tq) => {
                  const used = Number(tq.used_bytes) || 0;
                  const quota = Number(tq.storage_quota_bytes) || 0;
                  const pct = quota > 0 ? (used / quota) * 100 : 0;
                  const levelLabel =
                    pct >= 90
                      ? isEs
                        ? "Crítico"
                        : "Critical"
                      : pct >= 75
                      ? isEs
                        ? "Advertencia"
                        : "Warning"
                      : isEs
                      ? "Normal"
                      : "Normal";
                  return (
                    <tr key={tq.id}>
                      <td>
                        <strong>{tq.full_name}</strong>
                        <div className="hint">{tq.email}</div>
                      </td>
                      <td>{formatNumber(Number((used / (1024 * 1024)).toFixed(2)), locale)} MB</td>
                      <td>
                        {quota > 0
                          ? `${formatNumber(Number((quota / 1073741824).toFixed(2)), locale)} GB`
                          : isEs
                          ? "Ilimitado"
                          : "Unlimited"}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            pct >= 90
                              ? "badge-danger"
                              : pct >= 75
                              ? "badge-warning"
                              : "badge-success"
                          }`}
                        >
                          {levelLabel} ({Math.round(pct)}%)
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
