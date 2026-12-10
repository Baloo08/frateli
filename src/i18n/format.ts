import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

export type Locale = "es" | "en";
export type Messages = typeof esMessages;

export function getMessages(locale: Locale): Messages {
  return locale === "en" ? enMessages : esMessages;
}

export function parseAcceptLanguage(headerValue: string | null | undefined): Locale | null {
  if (!headerValue) return null;
  const parsed = headerValue
    .split(",")
    .map((part, index) => {
      const [rawTag, ...params] = part.trim().split(";");
      const tag = (rawTag ?? "").trim().toLowerCase();
      let q = 1;
      for (const param of params) {
        const match = param.trim().match(/^q\s*=\s*([0-9.]+)$/i);
        if (match) {
          const num = Number(match[1]);
          if (Number.isFinite(num)) q = num;
        }
      }
      return { tag, q, index };
    })
    .filter((entry) => entry.tag.length > 0 && entry.q > 0)
    .sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));

  for (const entry of parsed) {
    if (entry.tag === "es" || entry.tag.startsWith("es-")) {
      return "es";
    }
    if (entry.tag === "en" || entry.tag.startsWith("en-")) {
      return "en";
    }
  }
  return null;
}

export function formatDateTime(
  date: Date | string | number,
  locale: Locale,
  timeZone?: string
): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return typeof date === "string" ? date : "";
  }
  const intlLocale = locale === "es" ? "es-419" : "en-US";
  const tz = timeZone && timeZone.trim() ? timeZone.trim() : undefined;
  try {
    return new Intl.DateTimeFormat(intlLocale, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(tz ? { timeZone: tz } : {}),
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat(intlLocale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  }
}

export function formatNumber(
  value: number,
  locale: Locale,
  options?: Intl.NumberFormatOptions
): string {
  const intlLocale = locale === "es" ? "es-419" : "en-US";
  return new Intl.NumberFormat(intlLocale, options).format(value);
}

export function translateStatus(status: string, locale: Locale): string {
  const dict = getMessages(locale).statuses as Record<string, string>;
  return dict[status] ?? status;
}

export function translateRole(role: string, locale: Locale): string {
  const dict = getMessages(locale).roles as Record<string, string>;
  return dict[role] ?? role;
}

export function translateLessonType(lessonType: string, locale: Locale): string {
  const dict = getMessages(locale).lessonTypes as Record<string, string>;
  return dict[lessonType] ?? lessonType;
}

export function translatePortal(portal: string, locale: Locale): string {
  const dict = getMessages(locale).portals as Record<string, string>;
  return dict[portal] ?? portal;
}
