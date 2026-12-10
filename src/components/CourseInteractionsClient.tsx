"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDateTime, type Locale } from "@/i18n/format";

interface DiscussionPost {
  id: string;
  parent_id?: string | null;
  author_name: string;
  author_role?: string;
  is_pinned?: boolean;
  is_resolved?: boolean;
  content_locale?: "es" | "en";
  body: string;
  created_at: string;
}

interface DirectMessage {
  id: string;
  sender_name: string;
  recipient_name: string;
  content_locale?: "es" | "en";
  body: string;
  created_at: string;
}

export function CourseInteractionsClient({
  course,
  posts,
  recipients,
  messages,
  locale,
  timeZone = "UTC",
  canModerate = false,
}: {
  course: { id: string; title_es: string; title_en: string };
  posts: DiscussionPost[];
  recipients: { id: string; full_name: string; email: string }[];
  messages: DirectMessage[];
  locale: Locale;
  timeZone?: string;
  canModerate?: boolean;
}) {
  const router = useRouter();
  const isEs = locale === "es";
  const [postBody, setPostBody] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [announcementBody, setAnnouncementBody] = useState("");
  const [dmRecipient, setDmRecipient] = useState(recipients[0]?.id || "");
  const [dmBody, setDmBody] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitPost(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/teach/courses/${course.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "post_discussion",
          parentId: replyParentId,
          body: postBody,
          contentLocale: locale,
        }),
      });
      if (res.ok) {
        setPostBody("");
        setReplyParentId(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!announcementBody.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/teach/courses/${course.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_announcement",
          body: announcementBody,
          contentLocale: locale,
        }),
      });
      if (res.ok) {
        setAnnouncementBody("");
        setStatusMsg(isEs ? "Aviso publicado y notificado." : "Announcement posted and notified.");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function moderatePost(discussionId: string, patch: { isPinned?: boolean; isResolved?: boolean }) {
    setBusy(true);
    try {
      const res = await fetch(`/api/teach/courses/${course.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "moderate_discussion",
          discussionId,
          ...patch,
        }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitDm(e: React.FormEvent) {
    e.preventDefault();
    if (!dmRecipient) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/teach/courses/${course.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_dm",
          recipientId: dmRecipient,
          body: dmBody,
          contentLocale: locale,
        }),
      });
      if (res.ok) {
        setDmBody("");
        setStatusMsg(isEs ? "Mensaje enviado." : "Message sent.");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const rootPosts = posts.filter((p) => !p.parent_id);
  const repliesByParent = new Map<string, DiscussionPost[]>();
  for (const p of posts) {
    if (p.parent_id) {
      const list = repliesByParent.get(p.parent_id) ?? [];
      list.push(p);
      repliesByParent.set(p.parent_id, list);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h1>{isEs ? "Interacción con Estudiantes (Foro y Mensajes 1:1)" : "Course Q&A & Direct Messages"}</h1>
        <p className="hint">{isEs ? course.title_es : course.title_en}</p>
        <div aria-live="polite">
          {statusMsg && <div className="alert alert-success">{statusMsg}</div>}
        </div>
      </section>

      {canModerate && (
        <section className="card stack">
          <h2>{isEs ? "Enviar aviso oficial a estudiantes inscritos" : "Send Official Course Announcement"}</h2>
          <form onSubmit={submitAnnouncement} className="stack">
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="ann-body">{isEs ? "Contenido del aviso" : "Announcement message"}</label>
              <textarea
                id="ann-body"
                required
                value={announcementBody}
                onChange={(e) => setAnnouncementBody(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {isEs ? "Publicar aviso fijado" : "Post pinned announcement"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="grid-2">
        <div className="card stack">
          <h2>{isEs ? "Foro del curso" : "Course Q&A Forum"}</h2>
          <form onSubmit={submitPost} className="stack">
            {replyParentId && (
              <div className="alert row" style={{ justifyContent: "space-between" }}>
                <span>{isEs ? "Respondiendo a un hilo..." : "Replying to thread..."}</span>
                <button type="button" className="btn" onClick={() => setReplyParentId(null)}>
                  {isEs ? "Cancelar" : "Cancel"}
                </button>
              </div>
            )}
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="qa-body">{isEs ? "Escribir mensaje o respuesta" : "Write post or reply"}</label>
              <textarea id="qa-body" required value={postBody} onChange={(e) => setPostBody(e.target.value)} />
            </div>
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {replyParentId
                  ? isEs
                    ? "Publicar respuesta"
                    : "Post reply"
                  : isEs
                  ? "Publicar en foro"
                  : "Post to forum"}
              </button>
            </div>
          </form>

          <div className="stack">
            {rootPosts.map((p) => {
              const replies = repliesByParent.get(p.id) ?? [];
              const postLang =
                p.content_locale && p.content_locale !== locale ? p.content_locale : undefined;

              return (
                <article
                  key={p.id}
                  lang={postLang}
                  className="card stack"
                  style={{ background: "var(--bg-muted)", gap: "8px" }}
                >
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <div className="row" style={{ gap: "6px" }}>
                      <strong>{p.author_name}</strong>
                      {p.author_role && p.author_role !== "student" && (
                        <span className="badge badge-info">
                          {isEs ? "Docente oficial" : "Official Instructor"}
                        </span>
                      )}
                      {p.is_pinned && (
                        <span className="badge badge-warning">
                          {isEs ? "Fijado" : "Pinned"}
                        </span>
                      )}
                      {p.is_resolved && (
                        <span className="badge badge-success">
                          {isEs ? "Resuelto" : "Resolved"}
                        </span>
                      )}
                    </div>
                    <span className="hint">{formatDateTime(p.created_at, locale, timeZone)}</span>
                  </div>

                  <p style={{ margin: 0 }}>{p.body}</p>

                  <div className="row" style={{ gap: "8px" }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setReplyParentId(p.id)}
                    >
                      {isEs ? "Responder" : "Reply"}
                    </button>
                    {canModerate && (
                      <>
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => void moderatePost(p.id, { isPinned: !p.is_pinned })}
                        >
                          {p.is_pinned ? (isEs ? "Desfijar" : "Unpin") : isEs ? "Fijar" : "Pin"}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => void moderatePost(p.id, { isResolved: !p.is_resolved })}
                        >
                          {p.is_resolved
                            ? isEs
                              ? "Reabrir"
                              : "Reopen"
                            : isEs
                            ? "Marcar resuelto"
                            : "Resolve"}
                        </button>
                      </>
                    )}
                  </div>

                  {replies.length > 0 && (
                    <div className="stack" style={{ paddingLeft: "16px", borderLeft: "2px solid var(--border-subtle)" }}>
                      {replies.map((rep) => (
                        <div
                          key={rep.id}
                          lang={
                            rep.content_locale && rep.content_locale !== locale
                              ? rep.content_locale
                              : undefined
                          }
                          className="card stack"
                          style={{ gap: "4px" }}
                        >
                          <div className="row" style={{ justifyContent: "space-between" }}>
                            <div className="row" style={{ gap: "6px" }}>
                              <strong>{rep.author_name}</strong>
                              {rep.author_role && rep.author_role !== "student" && (
                                <span className="badge badge-info">
                                  {isEs ? "Docente oficial" : "Official Instructor"}
                                </span>
                              )}
                            </div>
                            <span className="hint">{formatDateTime(rep.created_at, locale, timeZone)}</span>
                          </div>
                          <p style={{ margin: 0 }}>{rep.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        <div className="card stack">
          <h2>{isEs ? "Mensajería directa 1:1" : "1:1 Direct Messages"}</h2>
          {recipients.length === 0 ? (
            <p className="hint">{isEs ? "No hay destinatarios disponibles aún." : "No recipients available yet."}</p>
          ) : (
            <form onSubmit={submitDm}>
              <div className="field">
                <label htmlFor="dm-rec">{isEs ? "Destinatario" : "Recipient"}</label>
                <select id="dm-rec" value={dmRecipient} onChange={(e) => setDmRecipient(e.target.value)}>
                  {recipients.map((r) => (
                    <option key={r.id} value={r.id}>{r.full_name} ({r.email})</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="dm-msg">{isEs ? "Mensaje privado" : "Private message"}</label>
                <textarea id="dm-msg" required value={dmBody} onChange={(e) => setDmBody(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {isEs ? "Enviar mensaje" : "Send message"}
              </button>
            </form>
          )}

          <div className="stack">
            {messages.map((msg) => (
              <article
                key={msg.id}
                lang={
                  msg.content_locale && msg.content_locale !== locale
                    ? msg.content_locale
                    : undefined
                }
                className="card"
                style={{ background: "var(--bg-muted)" }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{msg.sender_name} → {msg.recipient_name}</strong>
                  <span className="hint">{formatDateTime(msg.created_at, locale, timeZone)}</span>
                </div>
                <p style={{ marginBottom: 0 }}>{msg.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
