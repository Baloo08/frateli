import { Auth0Client } from "@auth0/nextjs-auth0/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAppBaseUrl, getEnv } from "./env";

let cachedAuth0Client: Auth0Client | null = null;
let cachedKey: string | null = null;

export function isAuth0Configured(): boolean {
  const env = getEnv();
  const baseUrl = getAppBaseUrl();
  return Boolean(
    env.AUTH0_DOMAIN &&
      env.AUTH0_CLIENT_ID &&
      env.AUTH0_CLIENT_SECRET &&
      env.AUTH0_SECRET &&
      env.AUTH0_SECRET.length >= 32 &&
      /^https?:\/\//i.test(baseUrl)
  );
}

export function resetAuth0ClientCache(): void {
  cachedAuth0Client = null;
  cachedKey = null;
}

export function getAuth0Client(): Auth0Client | null {
  if (!isAuth0Configured()) return null;
  const env = getEnv();
  const baseUrl = getAppBaseUrl();
  const configKey = `${env.AUTH0_DOMAIN}|${env.AUTH0_CLIENT_ID}|${env.AUTH0_CLIENT_SECRET}|${env.AUTH0_SECRET}|${baseUrl}|${env.AUTH0_AUDIENCE ?? ""}`;

  if (!cachedAuth0Client || cachedKey !== configKey) {
    cachedAuth0Client = new Auth0Client({
      domain: env.AUTH0_DOMAIN!,
      clientId: env.AUTH0_CLIENT_ID!,
      clientSecret: env.AUTH0_CLIENT_SECRET!,
      secret: env.AUTH0_SECRET!,
      appBaseUrl: baseUrl,
      authorizationParameters: {
        scope: "openid profile email",
        ...(env.AUTH0_AUDIENCE ? { audience: env.AUTH0_AUDIENCE } : {}),
      },
      routes: {
        login: "/auth/login",
        callback: "/auth/callback",
        logout: "/auth/logout",
        profile: "/auth/profile",
      },
      signInReturnToPath: "/api/auth/post-login",
      async onCallback(error, ctx) {
        const origin = ctx.appBaseUrl || baseUrl;
        if (error) {
          return NextResponse.redirect(new URL("/login?error=auth_required", origin));
        }
        const fallback = new URL("/api/auth/post-login", origin);
        if (!ctx.returnTo) {
          return NextResponse.redirect(fallback);
        }
        try {
          const candidate = new URL(ctx.returnTo, origin);
          if (candidate.origin !== fallback.origin) {
            return NextResponse.redirect(fallback);
          }
          return NextResponse.redirect(candidate);
        } catch {
          return NextResponse.redirect(fallback);
        }
      },
      session: {
        rolling: true,
        inactivityDuration: 24 * 60 * 60,
        absoluteDuration: 7 * 24 * 60 * 60,
      },
    });
    cachedKey = configKey;
  }

  return cachedAuth0Client;
}

export async function getAuth0Session(req?: NextRequest) {
  const client = getAuth0Client();
  if (!client) return null;
  try {
    return req ? await client.getSession(req) : await client.getSession();
  } catch {
    return null;
  }
}

export const auth0 = {
  middleware(req: NextRequest | Request): Promise<NextResponse> {
    const client = getAuth0Client();
    if (!client) {
      return Promise.resolve(NextResponse.next());
    }
    return client.middleware(req);
  },
  getSession(req?: NextRequest) {
    return getAuth0Session(req);
  },
};
