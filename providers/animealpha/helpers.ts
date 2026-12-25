import { ProviderContext, SkipInterval } from "../types";

export const DEFAULT_BASE_URL = "https://animealpha.cc";
export const ANISKIP_ORIGIN = "https://api.aniskip.com";
export const ANILIST_GQL = "https://graphql.anilist.co";

const ANUBIS_COOKIE_NAME = "techaro.lol-anubis-auth-347ddb4a";
const KV_COOKIE_KEY = "animealpha_cookie";
const KV_UA_KEY = "animealpha_ua";
const KV_WAF_LOCK_KEY = "animealpha_waf_lock_ts";
const KV_WAF_COOLDOWN_KEY = "animealpha_waf_cooldown_until";
const WAF_LOCK_TTL_MS = 25000;
const WAF_COOLDOWN_MS = 25000;

export interface AlphaPostRef {
  id: string;
  title?: string;
  poster?: string;
}

export interface AlphaQualityRoute {
  label: string;
  shortQ: string;
  episodesPath: string;
}

export interface AlphaEpGroupRef {
  id: string;
  season: string;
  title: string;
  poster?: string;
  malId?: number;
  qualities: AlphaQualityRoute[];
}

export interface AlphaQualityDl {
  q: string;
  label: string;
  dlPath: string;
}

export interface AlphaStreamRef {
  id: string;
  season: string;
  ep: number;
  title: string;
  audioType?: string;
  malId?: number;
  qualities: AlphaQualityDl[];
  episodesFallback?: AlphaQualityRoute[];
}

const B64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";

export function encodeBase64(input: string): string {
  const utf8 = encodeURIComponent(input).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  let out = "";
  for (let i = 0; i < utf8.length; i += 3) {
    const b1 = utf8.charCodeAt(i);
    const has2 = i + 1 < utf8.length;
    const has3 = i + 2 < utf8.length;
    const b2 = has2 ? utf8.charCodeAt(i + 1) : 0;
    const b3 = has3 ? utf8.charCodeAt(i + 2) : 0;
    out += B64_CHARS[b1 >> 2];
    out += B64_CHARS[((b1 & 3) << 4) | (b2 >> 4)];
    out += has2 ? B64_CHARS[((b2 & 15) << 2) | (b3 >> 6)] : "=";
    out += has3 ? B64_CHARS[b3 & 63] : "=";
  }
  return out;
}

export function decodeBase64(input: string): string {
  const clean = input
    .replace(/[\r\n\s]/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean[i] || "=");
    const c2 = B64_CHARS.indexOf(clean[i + 1] || "=");
    const c3 = B64_CHARS.indexOf(clean[i + 2] || "=");
    const c4 = B64_CHARS.indexOf(clean[i + 3] || "=");
    if (c1 < 0 || c2 < 0) break;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0 && c3 < 64) bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 >= 0 && c4 < 64) bytes.push(((c3 & 3) << 6) | c4);
  }
  try {
    let pct = "";
    for (const b of bytes) pct += `%${b.toString(16).padStart(2, "0")}`;
    return decodeURIComponent(pct);
  } catch {
    return bytes.map((b) => String.fromCharCode(b)).join("");
  }
}

export function encodeRef<T>(prefix: string, payload: T): string {
  return `${prefix}:${encodeBase64(JSON.stringify(payload))}`;
}

export function decodeRef<T>(prefix: string, raw: string): T | null {
  if (!raw.startsWith(`${prefix}:`)) return null;
  try {
    return JSON.parse(decodeBase64(raw.slice(prefix.length + 1))) as T;
  } catch {
    return null;
  }
}

export async function getSetting<T>(
  providerContext: ProviderContext,
  key: string,
  fallback: T,
): Promise<T> {
  try {
    const val = await providerContext.kvStore?.get<T>(key);
    return val !== undefined && val !== null && val !== "" ? val : fallback;
  } catch {
    return fallback;
  }
}

export function extractOrigin(url: string): string {
  const m = url.match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

export async function getBaseUrl(
  providerContext: ProviderContext,
): Promise<string> {
  const override = await getSetting<string>(
    providerContext,
    "baseUrlOverride",
    "",
  );
  const trimmed = override.trim().replace(/\/+$/, "");
  if (trimmed && /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_BASE_URL;
}

export function normalizeUrl(
  href: string | undefined | null,
  baseUrl: string,
): string {
  if (!href) return "";
  const t = href.trim();
  if (!t || t.startsWith("#") || t.startsWith("javascript:")) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("//")) return `https:${t}`;
  const origin = extractOrigin(baseUrl) || DEFAULT_BASE_URL;
  if (t.startsWith("/")) return `${origin}${t}`;
  return `${origin}/${t}`;
}

export function extractAnimeId(urlOrPath: string): string {
  const m = urlOrPath.match(/\/anime\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : "";
}

export function shortQualityFromLabel(label: string): string {
  if (/2160|4k/i.test(label)) return "2160";
  if (/1920|1080/i.test(label)) return "1080";
  if (/1280|720/i.test(label)) return "720";
  if (/854|480/i.test(label)) return "480";
  if (/640|360/i.test(label)) return "360";
  const m = label.match(/(\d{3,4})p?/);
  return m ? m[1] : "1080";
}

export function qualityDisplay(shortQ: string): string {
  if (shortQ === "2160") return "2160p 4K";
  return `${shortQ}p`;
}

export function isChallengeResponse(body: string, status: number): boolean {
  if (status === 403 || status === 429 || status === 503) {
    if (!body || body.length < 400 || /not a bot|anubis|cloudflare|just a moment|attention required/i.test(body)) {
      return true;
    }
  }
  return /Making sure you're not a bot!|techaro\.lol|anubis_challenge|id="anubis_version"|Just a moment\.\.\.|cf-browser-verification/i.test(
    body,
  );
}

function parseCookiePairs(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!raw) return map;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k && !/^(path|domain|expires|max-age|samesite|secure|httponly)$/i.test(k)) {
      map[k] = v;
    }
  }
  return map;
}

export function mergeCookieStrings(existing: string, incoming: string | string[] | undefined): string {
  const map = parseCookiePairs(existing);
  const addRaw = (s: string) => {
    const first = s.split(";")[0];
    const eq = first.indexOf("=");
    if (eq > 0) {
      map[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  };
  if (Array.isArray(incoming)) {
    for (const item of incoming) {
      if (typeof item === "string") addRaw(item);
    }
  } else if (typeof incoming === "string") {
    // Handle multi-cookie header or semicolon-joined Cookie header
    if (incoming.includes(";")) {
      const parts = incoming.split(/,(?=[^;\s]+=)|;/);
      for (const p of parts) {
        const eq = p.indexOf("=");
        if (eq > 0) {
          const k = p.slice(0, eq).trim();
          const v = p.slice(eq + 1).trim();
          if (k && !/^(path|domain|expires|max-age|samesite|secure|httponly)$/i.test(k)) {
            map[k] = v;
          }
        }
      }
    } else {
      addRaw(incoming);
    }
  }
  return Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function extractCookieHeader(result: {
  cookies?: string;
  cookie?: string;
  cookieMap?: Record<string, string>;
}): string {
  if (typeof result.cookies === "string" && result.cookies.trim()) {
    return result.cookies.trim();
  }
  if (typeof result.cookie === "string" && result.cookie.trim()) {
    return result.cookie.trim();
  }
  if (result.cookieMap && typeof result.cookieMap === "object") {
    return Object.entries(result.cookieMap)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  return "";
}

let pendingWafPromise: Promise<{
  cookies: string;
  userAgent: string;
  html: string;
  url: string;
}> | null = null;

async function readJarCookies(
  providerContext: ProviderContext,
  url: string,
): Promise<string> {
  try {
    const fn = (
      providerContext as unknown as {
        getCookies?: (u: string) => Promise<Record<string, string>>;
      }
    ).getCookies;
    if (typeof fn !== "function") return "";
    const map = await fn(url);
    if (!map || typeof map !== "object") return "";
    return Object.entries(map)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  } catch {
    return "";
  }
}

async function readSession(
  providerContext: ProviderContext,
  url?: string,
): Promise<{ cookie: string; ua: string }> {
  const [kvCookie, ua, jarCookie] = await Promise.all([
    getSetting<string>(providerContext, KV_COOKIE_KEY, ""),
    getSetting<string>(providerContext, KV_UA_KEY, ""),
    url ? readJarCookies(providerContext, url) : Promise.resolve(""),
  ]);
  // Jar cookies win over stale kvStore entries on name clash
  const cookie = mergeCookieStrings(kvCookie, jarCookie);
  return { cookie, ua };
}

async function saveSession(
  providerContext: ProviderContext,
  cookie: string,
  ua?: string,
): Promise<void> {
  const kvStore = providerContext.kvStore;
  if (!kvStore) return;
  try {
    if (cookie) await kvStore.set(KV_COOKIE_KEY, cookie);
    if (ua && ua.trim()) await kvStore.set(KV_UA_KEY, ua.trim());
  } catch {
    // ignore storage errors
  }
}

async function setWafCooldown(
  providerContext: ProviderContext,
  untilMs: number,
): Promise<void> {
  try {
    await providerContext.kvStore?.set(KV_WAF_COOLDOWN_KEY, untilMs);
  } catch {
    // ignore
  }
}

export async function solveAnubisViaWebView(
  targetUrl: string,
  providerContext: ProviderContext,
  forceRefresh = false,
): Promise<{
  cookies: string;
  userAgent: string;
  html: string;
  url: string;
} | null> {
  const { kvStore, openWebView } = providerContext;
  const initialSession = await readSession(providerContext, targetUrl);

  const cooldownUntil = await getSetting<number>(
    providerContext,
    KV_WAF_COOLDOWN_KEY,
    0,
  );
  if (cooldownUntil > Date.now()) {
    return null;
  }

  if (kvStore) {
    const lockTs = await getSetting<number>(providerContext, KV_WAF_LOCK_KEY, 0);
    if (lockTs > 0 && Date.now() - lockTs < WAF_LOCK_TTL_MS) {
      const deadline = Date.now() + 18000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 350));
        const activeLock = await getSetting<number>(providerContext, KV_WAF_LOCK_KEY, 0);
        const latest = await readSession(providerContext, targetUrl);
        if ((latest.cookie && latest.cookie !== initialSession.cookie) || !activeLock) {
          return {
            cookies: latest.cookie,
            userAgent: latest.ua,
            html: "",
            url: "",
          };
        }
      }
    }
  }

  if (typeof openWebView !== "function") {
    return null;
  }

  if (!pendingWafPromise) {
    pendingWafPromise = (async () => {
      if (kvStore) await kvStore.set(KV_WAF_LOCK_KEY, Date.now()).catch(() => {});
      try {
        // Omit injectedJavaScript so PluginWebViewSolver lets Anubis auto-solve hidden (~1-2s)
        // before falling back to the visible dialog after SHOW_AFTER_MS (2.5s).
        const res = await openWebView(targetUrl, {
          title: "AnimeAlpha Verification",
          description:
            "Completing browser verification automatically...",
          waitForCookie: ANUBIS_COOKIE_NAME,
          ...(forceRefresh ? { force: true } : {}),
          timeoutMs: 45000,
        });
        const rawCookie = extractCookieHeader(
          res as {
            cookies?: string;
            cookie?: string;
            cookieMap?: Record<string, string>;
          },
        );
        const solvedCookie = mergeCookieStrings(initialSession.cookie, rawCookie);
        const solvedUa = String(res.userAgent || "").trim() || initialSession.ua;
        const solvedHtml = String(res.data || "");
        const hasAuthCookie = solvedCookie.includes(ANUBIS_COOKIE_NAME);
        if (!hasAuthCookie && (!solvedHtml || isChallengeResponse(solvedHtml, 200))) {
          await setWafCooldown(providerContext, Date.now() + WAF_COOLDOWN_MS);
        }
        await saveSession(providerContext, solvedCookie, solvedUa);
        return {
          cookies: solvedCookie,
          userAgent: solvedUa,
          html: solvedHtml,
          url: String(res.url || targetUrl),
        };
      } catch (err) {
        await setWafCooldown(providerContext, Date.now() + WAF_COOLDOWN_MS);
        throw err;
      } finally {
        if (kvStore) await kvStore.set(KV_WAF_LOCK_KEY, 0).catch(() => {});
      }
    })().finally(() => {
      pendingWafPromise = null;
    });
  }

  try {
    return await pendingWafPromise;
  } catch {
    return null;
  }
}

function buildHtmlHeaders(
  baseUrl: string,
  cookie?: string,
  ua?: string,
  referer?: string,
): Record<string, string> {
  const h: Record<string, string> = {
    "User-Agent": ua || "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: referer || `${baseUrl}/`,
  };
  if (cookie) h.Cookie = cookie;
  return h;
}

export async function alphaFetchHtml(
  pathOrUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  options?: { allowWebView?: boolean; referer?: string; timeoutMs?: number },
): Promise<{ html: string; url: string; baseUrl: string; cookie: string; ua: string }> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const targetUrl = normalizeUrl(pathOrUrl, baseUrl);
  const allowWebView = options?.allowWebView !== false;
  const timeoutMs = options?.timeoutMs ?? 12000;

  let session = await readSession(providerContext, targetUrl);
  let activeUa = session.ua || commonHeaders["User-Agent"] || "";

  const doGet = async (cookie?: string, ua?: string) => {
    const reqHeaders = buildHtmlHeaders(baseUrl, cookie, ua, options?.referer);
    try {
      const res = await axios.get<string>(targetUrl, {
        headers: reqHeaders,
        timeout: timeoutMs,
        signal,
      });
      const setCookie = (res as { headers?: Record<string, string | string[]> })
        ?.headers?.["set-cookie"];
      const nextCookie = setCookie
        ? mergeCookieStrings(cookie || "", setCookie)
        : cookie || "";
      if (nextCookie && nextCookie !== cookie) {
        await saveSession(providerContext, nextCookie, ua);
      }
      return {
        html: typeof res.data === "string" ? res.data : String(res.data || ""),
        status: (res as { status?: number }).status ?? 200,
        cookie: nextCookie,
      };
    } catch (err: unknown) {
      const resp = (
        err as {
          response?: {
            status?: number;
            data?: string;
            headers?: Record<string, string | string[]>;
          };
        }
      )?.response;
      if (resp) {
        const setCookie = resp.headers?.["set-cookie"];
        const nextCookie = setCookie
          ? mergeCookieStrings(cookie || "", setCookie)
          : cookie || "";
        return {
          html: typeof resp.data === "string" ? resp.data : "",
          status: resp.status ?? 403,
          cookie: nextCookie,
        };
      }
      return { html: "", status: 0, cookie: cookie || "" };
    }
  };

  let attempt = await doGet(session.cookie, activeUa);
  if (attempt.html && !isChallengeResponse(attempt.html, attempt.status)) {
    await setWafCooldown(providerContext, 0);
    return {
      html: attempt.html,
      url: targetUrl,
      baseUrl,
      cookie: attempt.cookie,
      ua: activeUa,
    };
  }

  if (allowWebView && isChallengeResponse(attempt.html, attempt.status)) {
    const hadStaleCookie = session.cookie.includes(ANUBIS_COOKIE_NAME);
    const solved = await solveAnubisViaWebView(
      targetUrl,
      providerContext,
      hadStaleCookie,
    );
    if (solved) {
      const mergedCookie = mergeCookieStrings(attempt.cookie, solved.cookies);
      activeUa = solved.userAgent || activeUa;
      await saveSession(providerContext, mergedCookie, activeUa);

      const solvedNormPath = solved.url.split("?")[0].replace(/\/+$/, "");
      const targetNormPath = targetUrl.split("?")[0].replace(/\/+$/, "");
      if (
        solved.html &&
        !isChallengeResponse(solved.html, 200) &&
        solvedNormPath === targetNormPath
      ) {
        await setWafCooldown(providerContext, 0);
        return {
          html: solved.html,
          url: targetUrl,
          baseUrl,
          cookie: mergedCookie,
          ua: activeUa,
        };
      }

      attempt = await doGet(mergedCookie, activeUa);
      if (attempt.html && !isChallengeResponse(attempt.html, attempt.status)) {
        await setWafCooldown(providerContext, 0);
        return {
          html: attempt.html,
          url: targetUrl,
          baseUrl,
          cookie: attempt.cookie,
          ua: activeUa,
        };
      }
      // If OkHttp still receives an Anubis challenge immediately after WebView, apply cooldown
      // so touching other items does not trap the user in an openWebView loop.
      await setWafCooldown(providerContext, Date.now() + WAF_COOLDOWN_MS);
    }
  }

  return {
    html: "",
    url: targetUrl,
    baseUrl,
    cookie: attempt.cookie,
    ua: activeUa,
  };
}

export async function alphaFetchPublicText(
  pathOrUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ text: string; baseUrl: string }> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const targetUrl = normalizeUrl(pathOrUrl, baseUrl);
  const session = await readSession(providerContext, targetUrl);
  const ua =
    session.ua ||
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

  try {
    const res = await axios.get<string>(targetUrl, {
      headers: {
        "User-Agent": ua,
        Accept: "application/rss+xml, application/xml, text/xml, application/json, */*",
        Referer: `${baseUrl}/`,
        ...(session.cookie ? { Cookie: session.cookie } : {}),
      },
      timeout: 10000,
      signal,
    });
    const text = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
    if (!isChallengeResponse(text, (res as { status?: number }).status ?? 200)) {
      return { text, baseUrl };
    }
  } catch {
    // Fall through to HTML WebView helper if blocked
  }

  const fb = await alphaFetchHtml(targetUrl, providerContext, signal, {
    allowWebView: true,
  });
  return { text: fb.html, baseUrl: fb.baseUrl };
}

export async function alphaFetchToken(
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const session = await readSession(providerContext, baseUrl);
  const ua = session.ua || commonHeaders["User-Agent"] || "Mozilla/5.0";
  try {
    const res = await axios.get<{ token?: string }>(`${baseUrl}/get_token`, {
      headers: {
        "User-Agent": ua,
        Accept: "application/json, text/plain, */*",
        Referer: `${baseUrl}/`,
        ...(session.cookie ? { Cookie: session.cookie } : {}),
      },
      timeout: 7000,
      signal,
    });
    const setCookie = (res as { headers?: Record<string, string | string[]> })
      ?.headers?.["set-cookie"];
    if (setCookie) {
      await saveSession(
        providerContext,
        mergeCookieStrings(session.cookie, setCookie),
        ua,
      );
    }
    const parsed =
      typeof res.data === "string"
        ? (JSON.parse(res.data) as { token?: string })
        : res.data;
    return parsed?.token ? String(parsed.token) : "";
  } catch {
    return "";
  }
}

export interface AlphaDownloadLinksResp {
  state?: string;
  message?: string;
  player_html?: string;
  details_html?: string;
}

export async function alphaPostDownloadLinks(
  linksPathOrUrl: string,
  refererUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<AlphaDownloadLinksResp | null> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const targetUrl = normalizeUrl(linksPathOrUrl, baseUrl);
  const session = await readSession(providerContext, targetUrl);
  const ua = session.ua || commonHeaders["User-Agent"] || "Mozilla/5.0";

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const latest = await readSession(providerContext, targetUrl);
      const cookieStr = latest.cookie || session.cookie;
      const res = await axios.post<AlphaDownloadLinksResp>(
        targetUrl,
        "ads_ok=1",
        {
          headers: {
            "User-Agent": ua,
            Accept: "application/json, text/plain, */*",
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: baseUrl,
            Referer: refererUrl || `${baseUrl}/`,
            ...(cookieStr ? { Cookie: cookieStr } : {}),
          },
          timeout: 12000,
          signal,
        },
      );
      const setCookie = (res as { headers?: Record<string, string | string[]> })
        ?.headers?.["set-cookie"];
      if (setCookie) {
        await saveSession(
          providerContext,
          mergeCookieStrings(cookieStr, setCookie),
          ua,
        );
      }
      const raw = res.data;
      const parsed =
        typeof raw === "string"
          ? (JSON.parse(raw) as AlphaDownloadLinksResp)
          : raw;
      if (parsed?.state === "preparing" || parsed?.state === "loading") {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      if (parsed && (parsed.details_html || parsed.player_html)) {
        return parsed;
      }
      if (
        parsed?.state === "human_check" ||
        parsed?.state === "adcheck" ||
        (typeof raw === "string" && isChallengeResponse(raw, 200))
      ) {
        const solved = await solveAnubisViaWebView(refererUrl, providerContext);
        if (!solved) return null;
        continue;
      }
      return parsed || null;
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })
        ?.response;
      if (
        resp &&
        isChallengeResponse(
          typeof resp.data === "string" ? resp.data : "",
          resp.status ?? 403,
        )
      ) {
        const solved = await solveAnubisViaWebView(refererUrl, providerContext);
        if (!solved) return null;
        continue;
      }
      return null;
    }
  }
  return null;
}

export async function resolveAlphaRedirect(
  relOrAbs: string,
  refererUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ url: string; ua: string; bouncedWithNewCookie?: boolean }> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const fullUrl = normalizeUrl(relOrAbs, baseUrl);
  const session = await readSession(providerContext, fullUrl);
  const ua = session.ua || commonHeaders["User-Agent"] || "Mozilla/5.0";
  if (!fullUrl) return { url: "", ua };

  const tryResolve = async (cookieStr: string) => {
    try {
      const res = await axios.get<string>(fullUrl, {
        headers: {
          "User-Agent": ua,
          Accept: "*/*",
          Referer: refererUrl || `${baseUrl}/`,
          ...(cookieStr ? { Cookie: cookieStr } : {}),
        },
        maxRedirects: 0,
        validateStatus: (s: number) => s >= 200 && s < 400,
        timeout: 10000,
        signal,
      } as Parameters<typeof axios.get>[1]);

      const hdrs = (res as { headers?: Record<string, string | string[]> })
        ?.headers;
      const setCookie = hdrs?.["set-cookie"];
      let cookieChanged = false;
      if (setCookie) {
        const merged = mergeCookieStrings(cookieStr, setCookie);
        cookieChanged = merged !== cookieStr;
        if (cookieChanged) {
          await saveSession(providerContext, merged, ua);
        }
      }
      const locRaw = hdrs?.location || hdrs?.Location;
      const loc = Array.isArray(locRaw) ? locRaw[0] : locRaw || "";
      if (loc) {
        const absLoc = normalizeUrl(loc, baseUrl);
        // If /r/ bounced back to /download/ because av1_client_id was freshly assigned, retry POST /download-links/ once
        if (/animealpha\.cc\/download\//i.test(absLoc)) {
          return {
            url: "",
            needsWebView: !cookieChanged,
            bouncedWithNewCookie: cookieChanged,
          };
        }
        return { url: absLoc, needsWebView: false, bouncedWithNewCookie: false };
      }
      return { url: "", needsWebView: false, bouncedWithNewCookie: false };
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })
        ?.response;
      if (
        resp &&
        isChallengeResponse(
          typeof resp.data === "string" ? resp.data : "",
          resp.status ?? 403,
        )
      ) {
        return { url: "", needsWebView: true, bouncedWithNewCookie: false };
      }
      return { url: "", needsWebView: false, bouncedWithNewCookie: false };
    }
  };

  let res = await tryResolve(session.cookie);
  if (!res.url && res.bouncedWithNewCookie) {
    return { url: "", ua, bouncedWithNewCookie: true };
  }
  if (!res.url && res.needsWebView) {
    const hadCookie = session.cookie.includes(ANUBIS_COOKIE_NAME);
    const solved = await solveAnubisViaWebView(refererUrl || fullUrl, providerContext, hadCookie);
    if (solved) {
      const latest = await readSession(providerContext, fullUrl);
      res = await tryResolve(latest.cookie || solved.cookies);
      return { url: res.url, ua: solved.userAgent || ua };
    }
  }
  return { url: res.url, ua };
}

export function cleanText(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const malIdCache = new Map<string, number>();

export async function lookupMalIdByTitle(
  title: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<number> {
  const cleanTitle = title
    .replace(/\((?:sub|dub|dual audio|\d{4})\)/gi, "")
    .replace(/season\s+\d+/gi, "")
    .trim();
  if (!cleanTitle) return 0;
  const cacheKey = cleanTitle.toLowerCase();
  if (malIdCache.has(cacheKey)) {
    return malIdCache.get(cacheKey) || 0;
  }

  try {
    const query = `query ($search: String) { Media(search: $search, type: ANIME) { idMal } }`;
    const res = await providerContext.axios.post<{
      data?: { Media?: { idMal?: number | null } | null };
    }>(
      ANILIST_GQL,
      { query, variables: { search: cleanTitle } },
      {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        timeout: 4500,
        signal,
      },
    );
    const parsed =
      typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    const malId = Number(parsed?.data?.Media?.idMal || 0);
    malIdCache.set(cacheKey, malId);
    return malId;
  } catch {
    malIdCache.set(cacheKey, 0);
    return 0;
  }
}

export async function fetchAniSkipChapters(
  malId: number,
  ep: number,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<SkipInterval[]> {
  if (!malId || malId <= 0 || ep <= 0) return [];
  try {
    const url = `${ANISKIP_ORIGIN}/v2/skip-times/${malId}/${ep}?types=op&types=ed&types=recap&episodeLength=0`;
    const res = await providerContext.axios.get<{
      found?: boolean;
      results?: {
        skipType?: string;
        interval?: { startTime?: number; endTime?: number };
      }[];
    }>(url, {
      headers: { Accept: "application/json" },
      timeout: 4500,
      signal,
    });
    const parsed =
      typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    if (!parsed?.found || !Array.isArray(parsed.results)) return [];
    const out: SkipInterval[] = [];
    for (const r of parsed.results) {
      const from = Math.round(Number(r?.interval?.startTime));
      const to = Math.round(Number(r?.interval?.endTime));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
      const st = String(r.skipType || "").toLowerCase();
      const title =
        st === "op" ? "Intro" : st === "ed" ? "Outro" : st === "recap" ? "Recap" : "Chapter";
      out.push({ title, from, to });
    }
    return out;
  } catch {
    return [];
  }
}

export function sortQualitiesByPref<T extends { q: string }>(
  items: T[],
  preferredQuality: string,
): T[] {
  const rank = (q: string): number => {
    if (preferredQuality !== "auto" && q === preferredQuality) return 10000;
    const n = parseInt(q, 10);
    return Number.isFinite(n) ? n : 0;
  };
  return [...items].sort((a, b) => rank(b.q) - rank(a.q));
}
