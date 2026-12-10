import { cookies, headers } from "next/headers";
import {
  type Locale,
  type Messages,
  formatDateTime,
  formatNumber,
  getMessages,
  parseAcceptLanguage,
  translateLessonType,
  translatePortal,
  translateRole,
  translateStatus,
} from "./format";

export {
  type Locale,
  type Messages,
  formatDateTime,
  formatNumber,
  getMessages,
  parseAcceptLanguage,
  translateLessonType,
  translatePortal,
  translateRole,
  translateStatus,
};

export function resolveLocalePrecedence(opts: {
  explicitLang?: string | null;
  headerLocale?: string | null;
  cookieLocale?: string | null;
  userPreferred?: "es" | "en" | null;
  acceptLanguage?: string | null;
}): Locale {
  if (opts.explicitLang === "es" || opts.explicitLang === "en") {
    return opts.explicitLang;
  }
  if (opts.headerLocale === "es" || opts.headerLocale === "en") {
    return opts.headerLocale;
  }
  if (opts.cookieLocale === "es" || opts.cookieLocale === "en") {
    return opts.cookieLocale;
  }
  if (opts.userPreferred === "es" || opts.userPreferred === "en") {
    return opts.userPreferred;
  }
  const accepted = parseAcceptLanguage(opts.acceptLanguage);
  if (accepted) {
    return accepted;
  }
  return "es";
}

export async function getLocale(
  userPreferred?: "es" | "en" | null,
  explicitLang?: string | null
): Promise<Locale> {
  if (explicitLang === "es" || explicitLang === "en") {
    return explicitLang;
  }

  let headerLocale: string | null = null;
  let acceptLanguage: string | null = null;
  try {
    const hdrStore = await headers();
    headerLocale = hdrStore.get("x-frateli-locale");
    acceptLanguage = hdrStore.get("accept-language");
  } catch {
    // Outside request headers context
  }

  let cookieLocale: string | null = null;
  try {
    const cookieStore = await cookies();
    cookieLocale = cookieStore.get("frateli_locale")?.value ?? null;
  } catch {
    // Outside request cookies context
  }

  return resolveLocalePrecedence({
    explicitLang,
    headerLocale,
    cookieLocale,
    userPreferred,
    acceptLanguage,
  });
}
