import { ProviderContext, SkipInterval, TextTracks } from "../types";

export const MIRROR_DOMAINS = [
  "https://anipm.pk",
  "https://ani.vg",
  "https://ani.pm",
  "https://ani.nz",
];

export const BETA_ORIGIN = "https://beta.cno.to";
export const SETTLAR_ORIGIN = "https://embed.settlar.io";

export interface AniPmRef {
  id: number;
  source: "settlar" | "anilist";
  slug?: string;
  anilistId?: number;
  malId?: number;
  title?: string;
  ep?: number;
  dur?: number;
}

export interface AniPmAnimeItem {
  id: number;
  source?: string;
  slug?: string | null;
  title?: string;
  native?: string;
  poster?: string | null;
  banner?: string | null;
  year?: number | null;
  score?: number | null;
  rating?: string | null;
  duration?: string | number | null;
  status?: string | null;
  type?: string | null;
  genres?: string[];
  episodeCount?: number | null;
  subCount?: number | null;
  dubCount?: number | null;
  synopsis?: string | null;
  anilistId?: number | string | null;
  malId?: number | string | null;
  adult?: boolean;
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
  const m = url.match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : "";
}

export function normalizeUrl(
  href: string | undefined | null,
  baseUrl: string,
): string {
  if (!href) return "";
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("javascript:")) {
    return "";
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  const origin = extractOrigin(baseUrl) || MIRROR_DOMAINS[0];
  if (trimmed.startsWith("/")) return `${origin}${trimmed}`;
  return `${origin}/${trimmed}`;
}

export function resolvePlaylistUrl(baseUrl: string, rel: string): string {
  const t = rel.trim();
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("//")) return `https:${t}`;
  const origin = extractOrigin(baseUrl);
  if (t.startsWith("/")) return `${origin}${t}`;
  const cleanBase = baseUrl.split("?")[0].split("#")[0];
  const lastSlash = cleanBase.lastIndexOf("/");
  const dir = lastSlash >= 0 ? cleanBase.slice(0, lastSlash + 1) : `${origin}/`;
  return `${dir}${t}`;
}

let sessionActiveDomain = "";
const failedDomains = new Map<string, number>();
const FAILED_DOMAIN_TTL_MS = 3 * 60 * 1000;

export async function getBaseUrl(
  providerContext: ProviderContext,
): Promise<string> {
  const custom = await getSetting<string>(
    providerContext,
    "baseUrlOverride",
    "",
  );
  const cleaned = custom.trim().replace(/\/+$/, "");
  if (cleaned && /^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  if (sessionActiveDomain) {
    return sessionActiveDomain;
  }
  const active = await getSetting<string>(
    providerContext,
    "anipm_active_domain",
    "",
  );
  if (active && /^https?:\/\//i.test(active)) {
    return active.replace(/\/+$/, "");
  }
  return MIRROR_DOMAINS[0];
}

export async function fetchAniPmJson<T>(
  apiPath: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ data: T; baseUrl: string }> {
  const { axios, commonHeaders, kvStore } = providerContext;
  const primary = await getBaseUrl(providerContext);
  const now = Date.now();
  const ordered = [primary, ...MIRROR_DOMAINS.filter((d) => d !== primary)];
  const fresh: string[] = [];
  const stale: string[] = [];
  for (const d of ordered) {
    const failedAt = failedDomains.get(d);
    if (failedAt && now - failedAt < FAILED_DOMAIN_TTL_MS) {
      stale.push(d);
    } else {
      fresh.push(d);
    }
  }
  const candidates = [...fresh, ...stale];

  let lastErr: unknown = null;
  for (const domain of candidates) {
    const url = apiPath.startsWith("http")
      ? apiPath
      : `${domain}${apiPath.startsWith("/") ? "" : "/"}${apiPath}`;
    try {
      const res = await axios.get<T>(url, {
        headers: {
          "User-Agent": commonHeaders["User-Agent"] || "Mozilla/5.0",
          Accept: "application/json, text/plain, */*",
          Referer: `${domain}/`,
        },
        timeout: 4500,
        signal,
      });
      const parsed =
        typeof res.data === "string" ? (JSON.parse(res.data) as T) : res.data;
      failedDomains.delete(domain);
      sessionActiveDomain = domain;
      if (domain !== primary && kvStore) {
        kvStore.set("anipm_active_domain", domain).catch(() => {});
      }
      return { data: parsed, baseUrl: domain };
    } catch (err: unknown) {
      lastErr = err;
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404 || status === 400) {
        throw err;
      }
      failedDomains.set(domain, Date.now());
    }
  }
  throw lastErr || new Error("AniPM request failed on all mirror domains");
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

export function encodeRef(ref: AniPmRef): string {
  return `anipm_ref:${encodeBase64(JSON.stringify(ref))}`;
}

export function decodeRef(link: string): AniPmRef | null {
  if (link.startsWith("anipm_ref:")) {
    try {
      return JSON.parse(
        decodeBase64(link.slice("anipm_ref:".length)),
      ) as AniPmRef;
    } catch {
      return null;
    }
  }
  const idM = link.match(/[?&]id=(\d+)/);
  const srcM = link.match(/[?&]src=(settlar|anilist)/i);
  if (idM) {
    return {
      id: parseInt(idM[1], 10),
      source:
        srcM && srcM[1].toLowerCase() === "anilist" ? "anilist" : "settlar",
    };
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export function cleanSynopsis(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\(Source:[^)]+\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72)
    .replace(/-+$/, "");
}

export function padEp(ep: number): string {
  const s = String(Math.max(1, ep));
  return s.length >= 4 ? s : "0".repeat(4 - s.length) + s;
}

export function normalizeLangName(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const low = s.toLowerCase();
  if (low === "jpn" || low === "ja" || /japanese|日本語/i.test(s)) {
    return "Japanese";
  }
  if (low === "eng" || low === "en" || /english/i.test(s)) return "English";
  if (low === "spa" || low === "es" || /spanish/i.test(s)) return "Spanish";
  if (low === "fre" || low === "fra" || low === "fr" || /french/i.test(s)) {
    return "French";
  }
  if (low === "ger" || low === "deu" || low === "de" || /german/i.test(s)) {
    return "German";
  }
  if (low === "por" || low === "pt" || /portuguese/i.test(s)) {
    return "Portuguese";
  }
  if (low === "rus" || low === "ru" || /russian/i.test(s)) return "Russian";
  if (low === "ara" || low === "ar" || /arabic/i.test(s)) return "Arabic";
  if (/^und$/i.test(low)) return "";
  return s;
}

export function parseMasterPlaylist(
  playlistText: string,
  playlistUrl: string,
  durationSec?: number,
): {
  topQuality: string;
  maxBandwidth: number;
  estimatedSize: string;
  audioLanguages: string[];
  subtitles: TextTracks;
} {
  const lines = playlistText.split(/\r?\n/);
  const audioSet = new Set<string>();
  const subSeen = new Set<string>();
  const subtitles: TextTracks = [];
  let maxBandwidth = 0;
  let topHeight = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#EXT-X-MEDIA:")) {
      const typeM = line.match(/\bTYPE=([A-Z]+)/i);
      const nameM = line.match(/\bNAME="([^"]+)"/i);
      const langM = line.match(/\bLANGUAGE="([^"]+)"/i);
      const uriM = line.match(/\bURI="([^"]+)"/i);
      const mediaType = (typeM?.[1] || "").toUpperCase();

      if (mediaType === "AUDIO") {
        const label =
          normalizeLangName(nameM?.[1] || "") ||
          normalizeLangName(langM?.[1] || "");
        if (label) audioSet.add(label);
      } else if (mediaType === "SUBTITLES" && uriM?.[1]) {
        const uri = resolvePlaylistUrl(playlistUrl, uriM[1]);
        if (uri && !subSeen.has(uri)) {
          subSeen.add(uri);
          const title = nameM?.[1] || langM?.[1] || "Subtitles";
          subtitles.push({
            title,
            language: (langM?.[1] || title).slice(0, 8),
            type: uri.includes(".srt")
              ? "application/x-subrip"
              : uri.includes(".ttml")
                ? "application/ttml+xml"
                : "text/vtt",
            uri,
          });
        }
      }
      continue;
    }

    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const avgBwM = line.match(/\bAVERAGE-BANDWIDTH=(\d+)/i);
      const bwM = line.match(/\bBANDWIDTH=(\d+)/i);
      const resM = line.match(/\bRESOLUTION=\d+x(\d+)/i);
      const bw = avgBwM
        ? parseInt(avgBwM[1], 10)
        : bwM
          ? parseInt(bwM[1], 10)
          : 0;
      const h = resM ? parseInt(resM[1], 10) : 0;
      if (bw > maxBandwidth) maxBandwidth = bw;
      if (h > topHeight) topHeight = h;
    }
  }

  let topQuality = "1080";
  if (topHeight >= 1800) topQuality = "2160";
  else if (topHeight >= 900) topQuality = "1080";
  else if (topHeight >= 600) topQuality = "720";
  else if (topHeight >= 400) topQuality = "480";
  else if (topHeight > 0) topQuality = "360";

  let estimatedSize = "";
  if (maxBandwidth > 0 && durationSec && durationSec > 60) {
    const f = formatBytes((maxBandwidth * durationSec) / 8);
    if (f) estimatedSize = `~${f}`;
  }

  return {
    topQuality,
    maxBandwidth,
    estimatedSize,
    audioLanguages: Array.from(audioSet),
    subtitles,
  };
}

export function isCloudflareChallenge(html: string, status = 200): boolean {
  if (status === 403 || status === 503) {
    if (
      /Attention Required!|Just a moment|cf-challenge|cf_chl_|__CF\$cv\$params/i.test(
        html,
      )
    ) {
      return true;
    }
  }
  return /Just a moment\.\.\.|cf-browser-verification|challenges\.cloudflare\.com/i.test(
    html,
  );
}

function extractCookieHeader(result: {
  cookies?: string;
  cookie?: string;
  cookieMap?: Record<string, string>;
}): string {
  if (result.cookies && result.cookies.trim()) return result.cookies.trim();
  if (result.cookie && result.cookie.trim()) return result.cookie.trim();
  if (result.cookieMap && typeof result.cookieMap === "object") {
    return Object.entries(result.cookieMap)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  return "";
}

let pendingBetaWafPromise: Promise<{
  cookies: string;
  userAgent: string;
}> | null = null;

export async function fetchBetaHlsWithWaf(
  m3u8Url: string,
  watchUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{
  text: string;
  headers: Record<string, string>;
} | null> {
  const { axios, commonHeaders, kvStore, openWebView } = providerContext;

  const readSession = async () => ({
    cookie: await getSetting<string>(providerContext, "beta_cf_cookie", ""),
    ua: await getSetting<string>(providerContext, "beta_cf_ua", ""),
  });

  const buildHeaders = (cookie?: string, ua?: string): Record<string, string> => {
    const h: Record<string, string> = ua
      ? {
          "User-Agent": ua,
          Accept: "*/*",
          "Accept-Language": "en-US,en;q=0.9",
        }
      : {
          "User-Agent": commonHeaders["User-Agent"] || "Mozilla/5.0",
          Accept: "*/*",
        };
    h.Referer = `${BETA_ORIGIN}/`;
    if (cookie) h.Cookie = cookie;
    return h;
  };

  const tryFetch = async (cookie?: string, ua?: string) => {
    const reqHeaders = buildHeaders(cookie, ua);
    try {
      const res = await axios.get<string>(m3u8Url, {
        headers: reqHeaders,
        timeout: 6000,
        signal,
      });
      const text = typeof res.data === "string" ? res.data : String(res.data || "");
      const status = (res as { status?: number }).status ?? 200;
      return { text, status, reqHeaders };
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })
        ?.response;
      if (resp) {
        return {
          text: typeof resp.data === "string" ? resp.data : "",
          status: resp.status ?? 403,
          reqHeaders,
        };
      }
      return { text: "", status: 0, reqHeaders };
    }
  };

  const session = await readSession();
  let attempt = await tryFetch(session.cookie, session.ua);
  if (/^\s*#EXTM3U/i.test(attempt.text)) {
    return { text: attempt.text, headers: attempt.reqHeaders };
  }

  if (!isCloudflareChallenge(attempt.text, attempt.status)) {
    return null;
  }

  if (kvStore) {
    const lockTs = await getSetting<number>(providerContext, "beta_waf_lock_ts", 0);
    if (lockTs > 0 && Date.now() - lockTs < 25000) {
      const prevCookie = session.cookie;
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        const activeLock = await getSetting<number>(
          providerContext,
          "beta_waf_lock_ts",
          0,
        );
        const latest = await readSession();
        if ((latest.cookie && latest.cookie !== prevCookie) || !activeLock) {
          attempt = await tryFetch(latest.cookie, latest.ua);
          if (/^\s*#EXTM3U/i.test(attempt.text)) {
            return { text: attempt.text, headers: attempt.reqHeaders };
          }
          break;
        }
      }
    }
  }

  if (typeof openWebView !== "function") {
    return null;
  }

  if (!pendingBetaWafPromise) {
    pendingBetaWafPromise = (async () => {
      if (kvStore) await kvStore.set("beta_waf_lock_ts", Date.now());
      try {
        const result = await openWebView(watchUrl, {
          title: "AniPM Stream Verification",
          description: "Complete Cloudflare verification once to play AniPM streams",
          waitForCookie: "cf_clearance",
          timeoutMs: 120000,
        });
        const solvedCookie = extractCookieHeader(
          result as {
            cookies?: string;
            cookie?: string;
            cookieMap?: Record<string, string>;
          },
        );
        const solvedUa = (result.userAgent || "").trim();
        if (kvStore) {
          if (solvedCookie) await kvStore.set("beta_cf_cookie", solvedCookie);
          if (solvedUa) await kvStore.set("beta_cf_ua", solvedUa);
        }
        return { cookies: solvedCookie, userAgent: solvedUa };
      } finally {
        if (kvStore) await kvStore.set("beta_waf_lock_ts", 0);
      }
    })().finally(() => {
      pendingBetaWafPromise = null;
    });
  }

  try {
    const waf = await pendingBetaWafPromise;
    attempt = await tryFetch(waf.cookies, waf.userAgent);
    if (/^\s*#EXTM3U/i.test(attempt.text)) {
      return { text: attempt.text, headers: attempt.reqHeaders };
    }
  } catch {
    return null;
  }
  return null;
}

export interface BetaLibraryIndex {
  byId: Map<number, string>;
  byMal: Map<number, string>;
  byTitle: Map<string, string>;
}

let cachedLibrary: { idx: BetaLibraryIndex; at: number } | null = null;
let pendingLibraryPromise: Promise<BetaLibraryIndex | null> | null = null;
const LIBRARY_TTL_MS = 10 * 60 * 1000;

export function normalizeLibTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Loads and indexes Beta CNO's full library JSON once per session. */
export async function loadBetaLibrary(
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<BetaLibraryIndex | null> {
  if (cachedLibrary && Date.now() - cachedLibrary.at < LIBRARY_TTL_MS) {
    return cachedLibrary.idx;
  }
  if (pendingLibraryPromise) {
    return pendingLibraryPromise;
  }
  pendingLibraryPromise = (async () => {
    try {
      const res = await providerContext.axios.get<string>(
        `${BETA_ORIGIN}/library.json`,
        {
          headers: {
            "User-Agent":
              providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
            Referer: `${BETA_ORIGIN}/`,
          },
          timeout: 12000,
          signal,
        },
      );
      const data =
        typeof res.data === "string"
          ? (JSON.parse(res.data) as {
              titles?: {
                id?: number;
                mal?: number | null;
                title?: string | null;
                lib?: { folder?: string | null } | null;
              }[];
            })
          : (res.data as {
              titles?: {
                id?: number;
                mal?: number | null;
                title?: string | null;
                lib?: { folder?: string | null } | null;
              }[];
            });
      const byId = new Map<number, string>();
      const byMal = new Map<number, string>();
      const byTitle = new Map<string, string>();
      for (const item of data?.titles || []) {
        const folder = item?.lib?.folder?.trim();
        if (!folder) continue;
        if (item.id && Number.isFinite(Number(item.id))) {
          byId.set(Number(item.id), folder);
        }
        if (item.mal && Number.isFinite(Number(item.mal))) {
          if (!byMal.has(Number(item.mal))) byMal.set(Number(item.mal), folder);
        }
        if (item.title) {
          const norm = normalizeLibTitle(item.title);
          if (norm && !byTitle.has(norm)) byTitle.set(norm, folder);
        }
      }
      const idx = { byId, byMal, byTitle };
      cachedLibrary = { idx, at: Date.now() };
      return idx;
    } catch {
      return cachedLibrary?.idx || null;
    } finally {
      pendingLibraryPromise = null;
    }
  })();
  return pendingLibraryPromise;
}

/** Queries AniSkip v2 for Intro / Outro / Recap chapter timestamps by MAL ID. */
export async function fetchAniSkipIntervals(
  malId: number,
  ep: number,
  durSec: number,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<SkipInterval[]> {
  if (!malId || malId <= 0 || ep <= 0) return [];
  const base =
    `https://api.aniskip.com/v2/skip-times/${malId}/${ep}` +
    `?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&types[]=mixed-ed`;
  const candidates =
    durSec > 60 ? [`${base}&episodeLength=${Math.round(durSec)}`, base] : [base];

  for (const url of candidates) {
    try {
      const res = await providerContext.axios.get<{
        found?: boolean;
        results?: {
          skipType?: string;
          interval?: { startTime?: number; endTime?: number };
        }[];
      }>(url, {
        headers: {
          "User-Agent":
            providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
          Accept: "application/json",
        },
        timeout: 4000,
        signal,
      });
      const data =
        typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      if (!data?.found || !Array.isArray(data.results)) continue;
      const out: SkipInterval[] = [];
      for (const r of data.results) {
        const start = Number(r?.interval?.startTime);
        const end = Number(r?.interval?.endTime);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
          continue;
        }
        const t = String(r.skipType || "").toLowerCase();
        const title =
          t === "ed" || t === "mixed-ed"
            ? "Outro"
            : t === "recap"
              ? "Recap"
              : "Intro";
        out.push({
          title,
          from: Math.round(start),
          to: Math.round(end),
        });
      }
      if (out.length > 0) return out;
    } catch {
      // Retry without episodeLength or return empty
    }
  }
  return [];
}

let pendingSettlarWafPromise: Promise<{
  cookies: string;
  userAgent: string;
}> | null = null;

interface SettlarStreamPayload {
  master?: string;
  tracks?: { url?: string; label?: string; lang?: string }[];
  skip?: {
    intro?: { start?: number; end?: number };
    outro?: { start?: number; end?: number };
  };
}

function buildSettlarResponse(
  parsed: SettlarStreamPayload,
  reqHeaders: Record<string, string>,
) {
  const skips: SkipInterval[] = [];
  const intro = parsed.skip?.intro;
  const outro = parsed.skip?.outro;
  if (intro?.end && intro.end > (intro.start || 0)) {
    skips.push({
      title: "Intro",
      from: Math.round(intro.start || 0),
      to: Math.round(intro.end),
    });
  }
  if (outro?.end && outro.end > (outro.start || 0)) {
    skips.push({
      title: "Outro",
      from: Math.round(outro.start || 0),
      to: Math.round(outro.end),
    });
  }
  return {
    master: parsed.master || "",
    tracks: (parsed.tracks || [])
      .filter((t): t is { url: string; label?: string; lang?: string } =>
        Boolean(t?.url),
      )
      .map((t) => ({ url: t.url, label: t.label, lang: t.lang })),
    skips,
    headers: {
      "User-Agent": reqHeaders["User-Agent"],
      Accept: "*/*",
      Referer: `${SETTLAR_ORIGIN}/`,
      ...(reqHeaders.Cookie ? { Cookie: reqHeaders.Cookie } : {}),
    },
  };
}

/** Resolves Settlar backup HLS manifest, tracks, and skips with Cloudflare WAF support. */
export async function fetchSettlarStreamWithWaf(
  embedUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{
  master: string;
  tracks: { url: string; label?: string; lang?: string }[];
  skips: SkipInterval[];
  headers: Record<string, string>;
} | null> {
  const { axios, commonHeaders, kvStore, openWebView } = providerContext;
  const tMatch = embedUrl.match(/[?&]t=([^&]+)/);
  if (!tMatch?.[1]) return null;
  const streamApiUrl = `${SETTLAR_ORIGIN}/backup/v1/stream?t=${tMatch[1]}`;

  const readSession = async () => ({
    cookie: await getSetting<string>(providerContext, "settlar_cf_cookie", ""),
    ua: await getSetting<string>(providerContext, "settlar_cf_ua", ""),
  });

  const buildHeaders = (cookie?: string, ua?: string): Record<string, string> => {
    const h: Record<string, string> = {
      "User-Agent": ua || commonHeaders["User-Agent"] || "Mozilla/5.0",
      Accept: "application/json, text/plain, */*",
      Referer: embedUrl,
      Origin: SETTLAR_ORIGIN,
    };
    if (cookie) h.Cookie = cookie;
    return h;
  };

  const tryFetchJson = async (cookie?: string, ua?: string) => {
    const reqHeaders = buildHeaders(cookie, ua);
    try {
      const res = await axios.get<string>(streamApiUrl, {
        headers: reqHeaders,
        timeout: 6500,
        signal,
      });
      const raw =
        typeof res.data === "string" ? res.data : JSON.stringify(res.data);
      const parsed = JSON.parse(raw) as SettlarStreamPayload;
      return {
        ok: Boolean(parsed?.master),
        parsed,
        status: 200,
        text: raw,
        reqHeaders,
      };
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })
        ?.response;
      return {
        ok: false,
        parsed: null,
        status: resp?.status ?? 0,
        text: typeof resp?.data === "string" ? resp.data : "",
        reqHeaders,
      };
    }
  };

  const session = await readSession();
  let attempt = await tryFetchJson(session.cookie, session.ua);
  if (attempt.ok && attempt.parsed?.master) {
    return buildSettlarResponse(attempt.parsed, attempt.reqHeaders);
  }

  if (
    !isCloudflareChallenge(attempt.text, attempt.status) ||
    typeof openWebView !== "function"
  ) {
    return null;
  }

  if (!pendingSettlarWafPromise) {
    pendingSettlarWafPromise = (async () => {
      const result = await openWebView(embedUrl, {
        title: "AniPM Backup Verification",
        description:
          "Complete Cloudflare verification once to play this AniPM title",
        waitForCookie: "cf_clearance",
        timeoutMs: 120000,
      });
      const solvedCookie = extractCookieHeader(
        result as {
          cookies?: string;
          cookie?: string;
          cookieMap?: Record<string, string>;
        },
      );
      const solvedUa = (result.userAgent || "").trim();
      if (kvStore) {
        if (solvedCookie) await kvStore.set("settlar_cf_cookie", solvedCookie);
        if (solvedUa) await kvStore.set("settlar_cf_ua", solvedUa);
      }
      return { cookies: solvedCookie, userAgent: solvedUa };
    })().finally(() => {
      pendingSettlarWafPromise = null;
    });
  }

  try {
    const waf = await pendingSettlarWafPromise;
    attempt = await tryFetchJson(waf.cookies, waf.userAgent);
    if (attempt.ok && attempt.parsed?.master) {
      return buildSettlarResponse(attempt.parsed, attempt.reqHeaders);
    }
  } catch {
    return null;
  }
  return null;
}
