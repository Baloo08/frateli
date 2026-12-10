export interface StoredCookie {
  name: string;
  value: string;
  attributes: Record<string, string | boolean>;
}

export interface HttpResponse<T = unknown> {
  status: number;
  url: string;
  redirectChain: { status: number; location: string }[];
  headers: Headers;
  setCookies: StoredCookie[];
  text: string;
  json: T | null;
}

export function getBaseUrl(): string {
  return (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
}

export function isOfflineMode(): boolean {
  return process.env.E2E_OFFLINE === "1";
}

function parseSetCookieHeader(raw: string): StoredCookie | null {
  const parts = raw.split(";").map((p) => p.trim());
  const first = parts.shift();
  if (!first) return null;
  const eqIdx = first.indexOf("=");
  if (eqIdx <= 0) return null;

  const name = first.slice(0, eqIdx).trim();
  const value = first.slice(eqIdx + 1).trim();
  const attributes: Record<string, string | boolean> = {};

  for (const attr of parts) {
    const aEq = attr.indexOf("=");
    if (aEq === -1) {
      attributes[attr.toLowerCase()] = true;
    } else {
      attributes[attr.slice(0, aEq).toLowerCase()] = attr.slice(aEq + 1).trim();
    }
  }

  return { name, value, attributes };
}

function extractSetCookies(headers: Headers): StoredCookie[] {
  const anyHeaders = headers as Headers & { getSetCookie?: () => string[] };
  const rawList =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : headers.get("set-cookie")
      ? [headers.get("set-cookie") as string]
      : [];

  return rawList
    .map(parseSetCookieHeader)
    .filter((c): c is StoredCookie => c !== null);
}

export class E2EClient {
  readonly baseUrl: string;
  readonly cookies = new Map<string, StoredCookie>();

  constructor(baseUrl = getBaseUrl()) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  clearCookies(): void {
    this.cookies.clear();
  }

  setCookie(name: string, value: string): void {
    this.cookies.set(name, { name, value, attributes: { path: "/" } });
  }

  getCookieHeader(): string {
    return Array.from(this.cookies.values())
      .filter((c) => c.value !== "" && c.attributes["max-age"] !== "0")
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  }

  private absorbCookies(parsed: StoredCookie[]): void {
    for (const c of parsed) {
      if (c.value === "" || c.attributes["max-age"] === "0") {
        this.cookies.delete(c.name);
      } else {
        this.cookies.set(c.name, c);
      }
    }
  }

  async request<T = unknown>(
    pathOrUrl: string,
    opts: {
      method?: string;
      headers?: Record<string, string>;
      body?: string | FormData;
      followRedirects?: boolean;
      maxRedirects?: number;
    } = {}
  ): Promise<HttpResponse<T>> {
    const method = opts.method || "GET";
    const followRedirects = opts.followRedirects ?? true;
    const maxRedirects = opts.maxRedirects ?? 8;

    let currentUrl = pathOrUrl.startsWith("http")
      ? pathOrUrl
      : `${this.baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;

    const redirectChain: { status: number; location: string }[] = [];
    const allSetCookies: StoredCookie[] = [];

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const headers = new Headers(opts.headers || {});
      const cookieHeader = this.getCookieHeader();
      if (cookieHeader) {
        headers.set("cookie", cookieHeader);
      }

      const res = await fetch(currentUrl, {
        method: hop === 0 ? method : "GET",
        headers,
        body: hop === 0 ? opts.body : undefined,
        redirect: "manual",
      });

      const parsedCookies = extractSetCookies(res.headers);
      allSetCookies.push(...parsedCookies);
      this.absorbCookies(parsedCookies);

      const location = res.headers.get("location");
      const isRedirect = res.status >= 300 && res.status < 400 && Boolean(location);

      if (isRedirect && followRedirects && location) {
        redirectChain.push({ status: res.status, location });
        const resolved = new URL(location, currentUrl);
        // Never follow external redirects (e.g., Auth0 tenant authorize URL); return the redirect info
        if (resolved.origin !== new URL(this.baseUrl).origin) {
          const text = await res.text().catch(() => "");
          return {
            status: res.status,
            url: currentUrl,
            redirectChain,
            headers: res.headers,
            setCookies: allSetCookies,
            text,
            json: null,
          };
        }
        currentUrl = resolved.toString();
        continue;
      }

      const text = await res.text().catch(() => "");
      let json: T | null = null;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        try {
          json = JSON.parse(text) as T;
        } catch {
          json = null;
        }
      }

      return {
        status: res.status,
        url: currentUrl,
        redirectChain,
        headers: res.headers,
        setCookies: allSetCookies,
        text,
        json,
      };
    }

    throw new Error(`Exceeded maxRedirects (${maxRedirects}) starting from ${pathOrUrl}`);
  }

  async getHtml(path: string, headers?: Record<string, string>, followRedirects = true) {
    return this.request(path, { method: "GET", headers, followRedirects });
  }

  async getJson<T = Record<string, unknown>>(path: string, headers?: Record<string, string>) {
    return this.request<T>(path, { method: "GET", headers, followRedirects: false });
  }

  async postJson<T = Record<string, unknown>>(
    path: string,
    payload: unknown,
    headers?: Record<string, string>
  ) {
    return this.request<T>(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(headers || {}) },
      body: JSON.stringify(payload),
      followRedirects: false,
    });
  }

  async patchJson<T = Record<string, unknown>>(
    path: string,
    payload: unknown,
    headers?: Record<string, string>
  ) {
    return this.request<T>(path, {
      method: "PATCH",
      headers: { "content-type": "application/json", ...(headers || {}) },
      body: JSON.stringify(payload),
      followRedirects: false,
    });
  }

  async deleteJson<T = Record<string, unknown>>(path: string, headers?: Record<string, string>) {
    return this.request<T>(path, {
      method: "DELETE",
      headers,
      followRedirects: false,
    });
  }

  async postFormData<T = Record<string, unknown>>(
    path: string,
    formData: FormData,
    headers?: Record<string, string>
  ) {
    return this.request<T>(path, {
      method: "POST",
      headers,
      body: formData,
      followRedirects: false,
    });
  }

  async login(email: string, password: string) {
    return this.postJson<{ ok?: boolean; redirectTo?: string; error?: string }>("/api/auth/login", {
      email,
      password,
    });
  }

  async logout() {
    return this.postJson<{ ok?: boolean }>("/api/auth/logout", {});
  }

  async setLocale(locale: "es" | "en") {
    return this.postJson<{ ok?: boolean; locale?: string }>("/api/locale", { locale });
  }
}

export async function assertServerReachable(baseUrl = getBaseUrl()): Promise<void> {
  try {
    const res = await fetch(`${baseUrl}/api/health`, { method: "GET" });
    if (!res.ok && res.status !== 503) {
      throw new Error(`Unexpected health status ${res.status}`);
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `[E2E] Server is not reachable at ${baseUrl}. Start the app server or set E2E_BASE_URL. Cause: ${reason}`
    );
  }
}
