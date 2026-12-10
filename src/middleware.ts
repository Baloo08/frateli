import { NextRequest, NextResponse } from "next/server";
import { getAuth0Client, isAuth0Configured } from "@/lib/auth0";

const PROTECTED_PORTAL_PREFIXES = ["/admin", "/teach", "/learn", "/studio", "/account"];

function getValidLangParam(request: NextRequest): "es" | "en" | null {
  const lang = request.nextUrl.searchParams.get("lang");
  if (lang === "es" || lang === "en") return lang;
  return null;
}

function attachLocaleCookie(res: NextResponse, lang: "es" | "en"): NextResponse {
  res.cookies.set("frateli_locale", lang, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  return res;
}

function applyLocaleToNextResponse(
  res: NextResponse,
  request: NextRequest,
  lang: "es" | "en"
): NextResponse {
  if (res.status >= 300 && res.status < 400) {
    return attachLocaleCookie(res, lang);
  }
  const existingOverrides = res.headers.get("x-middleware-override-headers");
  const overrideList = existingOverrides
    ? existingOverrides.split(",").map((v) => v.trim()).filter(Boolean)
    : [];
  if (overrideList.length === 0) {
    for (const [key, value] of request.headers) {
      overrideList.push(key);
      res.headers.set(`x-middleware-request-${key}`, value);
    }
  }
  if (!overrideList.includes("x-frateli-locale")) {
    overrideList.push("x-frateli-locale");
  }
  res.headers.set("x-middleware-override-headers", overrideList.join(","));
  res.headers.set("x-middleware-request-x-frateli-locale", lang);
  return attachLocaleCookie(res, lang);
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const langParam = getValidLangParam(request);

  if (!isAuth0Configured()) {
    if (pathname.startsWith("/auth/")) {
      if (pathname === "/auth/profile" || pathname === "/auth/access-token") {
        return NextResponse.json({ error: "Auth0 is not configured" }, { status: 503 });
      }
      return NextResponse.redirect(new URL("/login?auth0=unconfigured", request.url));
    }

    const isProtectedPortal = PROTECTED_PORTAL_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
    if (isProtectedPortal) {
      const hasLocalSessionCookie = Boolean(
        request.cookies.get("frateli_session")?.value ||
          request.cookies.get("__Host-frateli_session")?.value
      );
      if (!hasLocalSessionCookie) {
        const loginUrl = new URL("/login", request.url);
        loginUrl.searchParams.set("returnTo", `${pathname}${search}`);
        const redir = NextResponse.redirect(loginUrl);
        return langParam ? attachLocaleCookie(redir, langParam) : redir;
      }
    }

    if (langParam && !pathname.startsWith("/api/")) {
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-frateli-locale", langParam);
      const res = NextResponse.next({ request: { headers: requestHeaders } });
      return attachLocaleCookie(res, langParam);
    }

    return NextResponse.next();
  }

  const client = getAuth0Client()!;
  const authRes = await client.middleware(request);

  // 1. Auth0 v4 routes (/auth/login, /auth/logout, /auth/callback, /auth/profile)
  //    MUST return authRes untouched so OAuth redirects and cookies are preserved.
  if (pathname.startsWith("/auth")) {
    return authRes;
  }

  // 2. API routes (/api/*) MUST NOT be redirected in middleware; route handlers return 401/403 JSON.
  if (pathname.startsWith("/api")) {
    return authRes;
  }

  // 3. Protected portal pages: only fast-redirect if NEITHER Auth0 session NOR local DB cookie exists.
  const isProtectedPortal = PROTECTED_PORTAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (isProtectedPortal) {
    const auth0Session = await client.getSession(request);
    const hasLocalSessionCookie = Boolean(
      request.cookies.get("frateli_session")?.value ||
        request.cookies.get("__Host-frateli_session")?.value
    );
    if (!auth0Session && !hasLocalSessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("returnTo", `${pathname}${search}`);
      const redir = NextResponse.redirect(loginUrl);
      return langParam ? attachLocaleCookie(redir, langParam) : redir;
    }
  }

  if (langParam) {
    return applyLocaleToNextResponse(authRes, request, langParam);
  }

  return authRes;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|api/health).*)",
  ],
};
