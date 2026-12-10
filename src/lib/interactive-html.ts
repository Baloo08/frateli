import {
  defaultTreeAdapter,
  parse,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
} from "parse5";

export const INTERACTIVE_CSP_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;";

export type InteractiveResourceKind = "simulation" | "minigame";
export type InteractiveSourceProvider = "ai_generated" | "manual";

export interface InteractiveResourceRecord {
  id: string;
  slug: string;
  title_es: string;
  title_en: string;
  description_es: string;
  description_en: string;
  resource_kind: InteractiveResourceKind;
  html_content: string;
  instructions_es: string | null;
  instructions_en: string | null;
  topic_prompt: string | null;
  source_provider: InteractiveSourceProvider;
  course_id: string | null;
  lesson_id: string | null;
  created_by: string | null;
  is_published: boolean;
  created_at: string;
  updated_at: string;
  course_title_es?: string | null;
  course_title_en?: string | null;
  lesson_title_es?: string | null;
  lesson_title_en?: string | null;
}

const NS_HTML = "http://www.w3.org/1999/xhtml";
const VALID_LANG_RE = /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/;
const SAFE_ATTR_NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9._:-]*$/;

const STRIPPED_ELEMENTS = new Set([
  "base",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "noscript",
]);

const DANGEROUS_HTTP_EQUIV = new Set([
  "refresh",
  "content-security-policy",
  "content-security-policy-report-only",
  "set-cookie",
]);

const DANGEROUS_LINK_RELS = new Set([
  "stylesheet",
  "preload",
  "prefetch",
  "modulepreload",
  "preconnect",
  "dns-prefetch",
  "import",
  "manifest",
  "pingback",
  "prerender",
]);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function randomShortId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(16).slice(2, 10).padEnd(8, "0");
}

export function normalizeInteractiveSlug(
  input: string,
  fallbackPrefix = "interactive"
): string {
  const ascii = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 80)
    .replace(/-+$/g, "");

  if (ascii.length > 0) {
    return ascii;
  }

  const safePrefix =
    fallbackPrefix
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "interactive";

  return `${safePrefix}-${randomShortId()}`;
}

function normalizeAttrToken(val: string): string {
  return val
    .replace(/[\u0000-\u0020\u007f]+/g, "")
    .replace(/\u2010/g, "-")
    .toLowerCase();
}

function fullAttrName(attr: { name: string; prefix?: string }): string {
  return (attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name).toLowerCase();
}

function isDangerousMeta(attrs: Array<{ name: string; value: string; prefix?: string }>): boolean {
  return attrs.some(
    (attr) =>
      !attr.prefix &&
      attr.name.toLowerCase() === "http-equiv" &&
      DANGEROUS_HTTP_EQUIV.has(normalizeAttrToken(attr.value))
  );
}

function hasAnySrcOrHref(attrs: Array<{ name: string; value: string; prefix?: string }>): boolean {
  return attrs.some((attr) => {
    const shortName = attr.name.toLowerCase();
    const prefixedName = fullAttrName(attr);
    return (
      shortName === "src" ||
      shortName === "href" ||
      prefixedName === "xlink:href"
    );
  });
}

function isSafeDataOrBlobUrl(raw: string): boolean {
  const normalized = raw.replace(/[\u0000-\u0020\u007f]+/g, "");
  return /^(?:data|blob):/i.test(normalized);
}

function isDangerousLink(attrs: Array<{ name: string; value: string; prefix?: string }>): boolean {
  for (const attr of attrs) {
    if (attr.prefix) continue;
    const name = attr.name.toLowerCase();
    if (name === "rel") {
      const relTokens = attr.value.toLowerCase().split(/[\t\n\f\r ]+/).filter(Boolean);
      if (relTokens.some((token) => DANGEROUS_LINK_RELS.has(token))) {
        return true;
      }
    }
    if (name === "href") {
      const normalized = attr.value.replace(/[\u0000-\u0020\u007f]+/g, "");
      if (normalized.length > 0 && !isSafeDataOrBlobUrl(normalized)) {
        return true;
      }
    }
    if (name === "imagesrcset") {
      const candidates = attr.value
        .split(",")
        .map((c) => c.trim().split(/[\t\n\f\r ]+/)[0] ?? "")
        .filter(Boolean);
      if (candidates.some((url) => !isSafeDataOrBlobUrl(url))) {
        return true;
      }
    }
  }
  return false;
}

function sanitizeEnvelopeAttributes(el: DefaultTreeAdapterTypes.Element): void {
  el.attrs = el.attrs.filter((attr) => {
    const full = fullAttrName(attr);
    if (/^on/i.test(attr.name) || /^on/i.test(full)) return false;
    return SAFE_ATTR_NAME_RE.test(full);
  });
}

function isSafeInlineScriptContent(text: string): boolean {
  const probe = parseFragment(`<script>${text}</script><i data-probe></i>`, {
    scriptingEnabled: true,
  });
  return probe.childNodes.some(
    (n) =>
      defaultTreeAdapter.isElementNode(n) &&
      n.tagName === "i" &&
      n.attrs.some((a) => a.name === "data-probe")
  );
}

function sanitizeInlineScriptChildren(el: DefaultTreeAdapterTypes.Element): void {
  const textParts: string[] = [];
  for (const child of el.childNodes) {
    if (defaultTreeAdapter.isTextNode(child)) {
      textParts.push(child.value);
    }
  }
  const combined = textParts.join("");
  if (!combined || isSafeInlineScriptContent(combined)) {
    return;
  }

  const repaired = `${combined}\n// </script>\n// -->`;
  if (isSafeInlineScriptContent(repaired)) {
    const appended = defaultTreeAdapter.createTextNode("\n// </script>\n// -->");
    appended.parentNode = el;
    el.childNodes.push(appended);
    return;
  }

  el.childNodes = [];
}

function sanitizeChildNodes(parent: DefaultTreeAdapterTypes.ParentNode): void {
  const kept: DefaultTreeAdapterTypes.ChildNode[] = [];

  for (const child of parent.childNodes) {
    if (defaultTreeAdapter.isElementNode(child)) {
      const tag = child.tagName.toLowerCase();

      if (STRIPPED_ELEMENTS.has(tag)) {
        continue;
      }
      if (tag === "meta" && isDangerousMeta(child.attrs)) {
        continue;
      }
      if (tag === "script" && hasAnySrcOrHref(child.attrs)) {
        continue;
      }
      if (tag === "link" && isDangerousLink(child.attrs)) {
        continue;
      }

      if (child.namespaceURI === NS_HTML && (tag === "html" || tag === "body")) {
        sanitizeEnvelopeAttributes(child);
      }

      sanitizeChildNodes(child);

      if (child.namespaceURI === NS_HTML && tag === "template" && "content" in child) {
        const templateContent = defaultTreeAdapter.getTemplateContent(child);
        if (templateContent) {
          sanitizeChildNodes(templateContent);
        }
      }

      if (child.namespaceURI !== NS_HTML && (tag === "style" || tag === "script")) {
        child.childNodes = child.childNodes.filter(
          (n) => !(defaultTreeAdapter.isTextNode(n) && n.value.includes("<"))
        );
      } else if (child.namespaceURI === NS_HTML && tag === "script") {
        sanitizeInlineScriptChildren(child);
      }

      kept.push(child);
      continue;
    }

    kept.push(child);
  }

  parent.childNodes = kept;
}

function findDocumentElements(doc: DefaultTreeAdapterTypes.Document): {
  doctypeNode: DefaultTreeAdapterTypes.DocumentType | null;
  topLevelComments: DefaultTreeAdapterTypes.CommentNode[];
  htmlEl: DefaultTreeAdapterTypes.Element | null;
  headEl: DefaultTreeAdapterTypes.Element | null;
  bodyEl: DefaultTreeAdapterTypes.Element | null;
} {
  let doctypeNode: DefaultTreeAdapterTypes.DocumentType | null = null;
  const topLevelComments: DefaultTreeAdapterTypes.CommentNode[] = [];
  let htmlEl: DefaultTreeAdapterTypes.Element | null = null;

  for (const child of doc.childNodes) {
    if (defaultTreeAdapter.isDocumentTypeNode(child)) {
      doctypeNode = child;
    } else if (defaultTreeAdapter.isCommentNode(child)) {
      topLevelComments.push(child);
    } else if (defaultTreeAdapter.isElementNode(child) && child.tagName === "html") {
      htmlEl = child;
    }
  }

  let headEl: DefaultTreeAdapterTypes.Element | null = null;
  let bodyEl: DefaultTreeAdapterTypes.Element | null = null;
  if (htmlEl) {
    for (const child of htmlEl.childNodes) {
      if (defaultTreeAdapter.isElementNode(child)) {
        if (child.tagName === "head" && !headEl) {
          headEl = child;
        } else if (child.tagName === "body" && !bodyEl) {
          bodyEl = child;
        }
      }
    }
  }

  return { doctypeNode, topLevelComments, htmlEl, headEl, bodyEl };
}

function serializeSafeEnvelopeAttrs(
  el: DefaultTreeAdapterTypes.Element | null,
  excludeNames: Set<string>
): string {
  if (!el) return "";
  const parts: string[] = [];
  for (const attr of el.attrs) {
    const name = fullAttrName(attr);
    if (excludeNames.has(name)) continue;
    if (/^on/i.test(attr.name) || /^on/i.test(name)) continue;
    if (!SAFE_ATTR_NAME_RE.test(name)) continue;
    parts.push(`${name}="${escapeHtml(attr.value)}"`);
  }
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

export function sanitizeInteractiveHtml(rawHtml: string): string {
  const source = rawHtml.replace(/\r\n/g, "\n").trim();
  if (!source) return "";

  const doc = parse(source, {
    scriptingEnabled: true,
    sourceCodeLocationInfo: true,
  });
  sanitizeChildNodes(doc);

  const { doctypeNode, topLevelComments, htmlEl, headEl, bodyEl } = findDocumentElements(doc);
  const hasExplicitEnvelope = Boolean(
    doctypeNode ||
      htmlEl?.sourceCodeLocation ||
      headEl?.sourceCodeLocation ||
      bodyEl?.sourceCodeLocation
  );

  if (hasExplicitEnvelope) {
    return serialize(doc).trim();
  }

  const fragment = defaultTreeAdapter.createDocumentFragment();
  fragment.childNodes = [
    ...topLevelComments,
    ...(headEl ? headEl.childNodes : []),
    ...(bodyEl ? bodyEl.childNodes : []),
  ];
  return serialize(fragment).trim();
}

export function buildSandboxedHtmlDocument(
  rawHtml: string,
  opts: { title: string; lang: "es" | "en" }
): string {
  const safeTitle = escapeHtml(opts.title || "Interactive Resource");
  const fallbackLang = opts.lang === "en" ? "en" : "es";
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${INTERACTIVE_CSP_POLICY}" />`;
  const source = rawHtml.replace(/\r\n/g, "\n").trim();

  if (!source) {
    return [
      "<!DOCTYPE html>",
      `<html lang="${fallbackLang}">`,
      "<head>",
      cspMeta,
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      `<title>${safeTitle}</title>`,
      "</head>",
      "<body>",
      "</body>",
      "</html>",
    ].join("\n");
  }

  const doc = parse(source, {
    scriptingEnabled: true,
    sourceCodeLocationInfo: true,
  });
  sanitizeChildNodes(doc);

  const { topLevelComments, htmlEl, headEl, bodyEl } = findDocumentElements(doc);

  let resolvedLang: string = fallbackLang;
  const langAttr = htmlEl?.attrs.find((a) => !a.prefix && a.name.toLowerCase() === "lang");
  if (langAttr && VALID_LANG_RE.test(langAttr.value.trim())) {
    resolvedLang = langAttr.value.trim();
  }
  const extraHtmlAttrs = serializeSafeEnvelopeAttrs(htmlEl, new Set(["lang"]));
  const bodyAttrs = serializeSafeEnvelopeAttrs(bodyEl, new Set());

  let hasViewport = false;
  let hasTitle = false;
  let headExtra = "";

  if (headEl) {
    headEl.childNodes = headEl.childNodes.filter((child) => {
      if (!defaultTreeAdapter.isElementNode(child)) return true;
      const tag = child.tagName.toLowerCase();
      if (tag === "meta") {
        if (child.attrs.some((a) => !a.prefix && a.name.toLowerCase() === "charset")) {
          return false;
        }
        if (
          child.attrs.some(
            (a) =>
              !a.prefix &&
              a.name.toLowerCase() === "name" &&
              a.value.trim().toLowerCase() === "viewport"
          )
        ) {
          hasViewport = true;
        }
      } else if (tag === "title") {
        hasTitle = true;
      }
      return true;
    });
    headExtra = serialize(headEl).trim();
  }

  let bodyContent = "";
  if (bodyEl) {
    if (topLevelComments.length > 0) {
      for (const comment of topLevelComments) {
        comment.parentNode = bodyEl;
      }
      bodyEl.childNodes = [...topLevelComments, ...bodyEl.childNodes];
    }
    bodyContent = serialize(bodyEl).trim();
  } else if (topLevelComments.length > 0) {
    const fragment = defaultTreeAdapter.createDocumentFragment();
    fragment.childNodes = topLevelComments;
    bodyContent = serialize(fragment).trim();
  }

  return [
    "<!DOCTYPE html>",
    `<html lang="${resolvedLang}"${extraHtmlAttrs}>`,
    "<head>",
    cspMeta,
    '<meta charset="utf-8" />',
    ...(hasViewport
      ? []
      : ['<meta name="viewport" content="width=device-width, initial-scale=1" />']),
    ...(hasTitle ? [] : [`<title>${safeTitle}</title>`]),
    ...(headExtra ? [headExtra] : []),
    "</head>",
    `<body${bodyAttrs}>`,
    ...(bodyContent ? [bodyContent] : []),
    "</body>",
    "</html>",
  ].join("\n");
}
