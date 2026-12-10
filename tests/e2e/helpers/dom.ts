import { parseDocument } from "htmlparser2";
import * as domutils from "domutils";
import type { Document, Element } from "domhandler";

export function parseHtml(html: string): Document {
  return parseDocument(html);
}

export function findByTag(root: Document | Element, tagName: string): Element[] {
  return domutils.getElementsByTagName(tagName, root, true);
}

export function getText(node: Element | Document): string {
  return domutils.textContent(node).replace(/\s+/g, " ").trim();
}

export function getHtmlLang(doc: Document): string | null {
  const htmlEls = findByTag(doc, "html");
  return htmlEls[0]?.attribs?.lang ?? null;
}

export function getPageTitle(doc: Document): string {
  const titleEls = findByTag(doc, "title");
  return titleEls[0] ? getText(titleEls[0]) : "";
}

export interface AccessibilityAudit {
  htmlLang: string | null;
  title: string;
  hasHeader: boolean;
  hasNav: boolean;
  hasMain: boolean;
  hasMainTarget: boolean;
  h1Count: number;
  hasSkipLink: boolean;
  unlabeledControls: string[];
  usesWindowPrompt: boolean;
  tablesWithoutCaptionOrHeaders: number;
}

function hasAncestorTag(el: Element, tagName: string): boolean {
  let cur = el.parent;
  while (cur) {
    if ("tagName" in cur && (cur as Element).tagName?.toLowerCase() === tagName) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

export function auditAccessibility(html: string): AccessibilityAudit {
  const doc = parseHtml(html);

  const htmlLang = getHtmlLang(doc);
  const title = getPageTitle(doc);
  const headers = findByTag(doc, "header");
  const navs = findByTag(doc, "nav");
  const mains = findByTag(doc, "main");
  const h1s = findByTag(doc, "h1");
  const anchors = findByTag(doc, "a");
  const labels = findByTag(doc, "label");
  const scripts = findByTag(doc, "script");
  const tables = findByTag(doc, "table");

  const labelForIds = new Set(
    labels.map((l) => l.attribs?.for).filter((v): v is string => Boolean(v))
  );

  const hasSkipLink = anchors.some((a) => {
    const href = a.attribs?.href || "";
    return href === "#main-content" || href.startsWith("#main");
  });

  const hasMainTarget = mains.some((m) => (m.attribs?.id || "").startsWith("main"));

  const controls = [
    ...findByTag(doc, "input"),
    ...findByTag(doc, "select"),
    ...findByTag(doc, "textarea"),
  ];

  const unlabeledControls: string[] = [];
  for (const ctrl of controls) {
    const tag = ctrl.tagName.toLowerCase();
    const type = (ctrl.attribs?.type || "").toLowerCase();
    if (tag === "input" && ["hidden", "submit", "button", "reset", "image"].includes(type)) {
      continue;
    }
    const id = ctrl.attribs?.id;
    const hasForLabel = Boolean(id && labelForIds.has(id));
    const hasWrappingLabel = hasAncestorTag(ctrl, "label");
    const hasAriaLabel = Boolean(ctrl.attribs?.["aria-label"]?.trim());
    const hasAriaLabelledBy = Boolean(ctrl.attribs?.["aria-labelledby"]?.trim());
    const hasTitle = Boolean(ctrl.attribs?.title?.trim());

    if (!hasForLabel && !hasWrappingLabel && !hasAriaLabel && !hasAriaLabelledBy && !hasTitle) {
      unlabeledControls.push(`<${tag} name="${ctrl.attribs?.name || ""}" type="${type}">`);
    }
  }

  let usesWindowPrompt = false;
  for (const sc of scripts) {
    const content = getText(sc);
    if (/\bwindow\.prompt\s*\(/.test(content)) {
      usesWindowPrompt = true;
      break;
    }
  }

  let tablesWithoutCaptionOrHeaders = 0;
  for (const tbl of tables) {
    const captions = findByTag(tbl, "caption");
    const ths = findByTag(tbl, "th");
    if (captions.length === 0 && ths.length === 0) {
      tablesWithoutCaptionOrHeaders++;
    }
  }

  return {
    htmlLang,
    title,
    hasHeader: headers.length > 0,
    hasNav: navs.length > 0,
    hasMain: mains.length > 0,
    hasMainTarget,
    h1Count: h1s.length,
    hasSkipLink,
    unlabeledControls,
    usesWindowPrompt,
    tablesWithoutCaptionOrHeaders,
  };
}

export interface SandboxedIframeInfo {
  sandbox: string | null;
  srcDoc: string | null;
  src: string | null;
  title: string | null;
  cspMetaContent: string | null;
}

export function findSandboxedIframes(html: string): SandboxedIframeInfo[] {
  const doc = parseHtml(html);
  const iframes = findByTag(doc, "iframe");
  return iframes.map((el) => {
    const srcDoc = el.attribs?.srcdoc ?? null;
    let cspMetaContent: string | null = null;
    if (srcDoc) {
      const innerDoc = parseHtml(srcDoc);
      const metas = findByTag(innerDoc, "meta");
      const cspMeta = metas.find(
        (m) => (m.attribs?.["http-equiv"] || "").toLowerCase() === "content-security-policy"
      );
      cspMetaContent = cspMeta?.attribs?.content ?? null;
    }
    return {
      sandbox: el.attribs?.sandbox ?? null,
      srcDoc,
      src: el.attribs?.src ?? null,
      title: el.attribs?.title ?? null,
      cspMetaContent,
    };
  });
}

function collectVisibleUiText(node: Element | Document, inSpanishSection = false): string[] {
  if ("tagName" in node) {
    const tag = node.tagName.toLowerCase();
    if (["script", "style", "noscript", "iframe"].includes(tag)) {
      return [];
    }
    // Skip user-generated content explicitly tagged lang="es" per WCAG 3.1.2
    const lang = node.attribs?.lang?.toLowerCase();
    if (lang && lang.startsWith("es") && tag !== "html") {
      return [];
    }
    if (inSpanishSection) {
      return [];
    }
  }

  const out: string[] = [];
  for (const child of node.children || []) {
    if (child.type === "text") {
      const trimmed = child.data.trim();
      if (trimmed) out.push(trimmed);
    } else if ("tagName" in child) {
      out.push(...collectVisibleUiText(child as Element, inSpanishSection));
    }
  }
  return out;
}

const FORBIDDEN_SPANISH_CHROME_IN_EN = [
  "Cerrar sesión",
  "Iniciar sesión",
  "Portal Superadministrativo",
  "Auditoría Inmutable",
  "Entrar al Campus",
  "Mi Aprendizaje",
  "Mis Certificados",
  "Solicitar acceso a Video Studio",
];

export function findSpanishUiLeaksInEnglishHtml(html: string): string[] {
  const doc = parseHtml(html);
  const visible = collectVisibleUiText(doc).join(" ");
  return FORBIDDEN_SPANISH_CHROME_IN_EN.filter((phrase) => visible.includes(phrase));
}

export function extractQuestionIdsFromCourseHtml(html: string): string[] {
  const doc = parseHtml(html);
  const inputs = findByTag(doc, "input");
  const ids: string[] = [];
  for (const inp of inputs) {
    const name = inp.attribs?.name || "";
    const match = /^q-([0-9a-f-]{36})$/i.exec(name);
    if (match && !ids.includes(match[1])) {
      ids.push(match[1]);
    }
  }
  return ids;
}

export function extractCertificateData(html: string): {
  codes: string[];
  pdfPaths: string[];
} {
  const codeMatches = html.match(/FRT-\d{4}-[A-HJ-NP-Z2-9]{8}/g) || [];
  const doc = parseHtml(html);
  const links = findByTag(doc, "a");
  const pdfPaths = links
    .map((a) => a.attribs?.href || "")
    .filter((href) => href.includes("/api/learn/certificates/") && href.endsWith("/pdf"));
  return {
    codes: Array.from(new Set(codeMatches)),
    pdfPaths: Array.from(new Set(pdfPaths)),
  };
}

