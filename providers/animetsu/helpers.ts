import { ProviderContext, SkipInterval, TextTracks } from "../types";

export const DEFAULT_API_BASE = "https://api.animetsu.site/v2/api/anime";
export const SITE_ORIGIN = "https://animetsu.site";
export const GRAPHQL_URL = "https://graphql.anilist.co";

export interface AnimetsuRef {
  id: number;
  malId?: number;
  title?: string;
  ep?: number;
  dur?: number;
  hasSub?: boolean;
  hasDub?: boolean;
}

export interface AniListMediaItem {
  id: number;
  idMal?: number | null;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  description?: string | null;
  format?: string | null;
  status?: string | null;
  seasonYear?: number | null;
  episodes?: number | null;
  duration?: number | null;
  averageScore?: number | null;
  genres?: string[];
  isAdult?: boolean;
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
  };
  bannerImage?: string | null;
  studios?: {
    nodes?: { name?: string | null }[];
  };
  relations?: {
    edges?: {
      relationType?: string;
      node?: AniListMediaItem;
    }[];
  };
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

export async function getApiBase(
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
  return DEFAULT_API_BASE;
}

export function extractOrigin(url: string): string {
  const m = url.match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : "";
}

export function resolvePlaylistUrl(baseUrl: string, relativeOrAbs: string): string {
  const t = relativeOrAbs.trim();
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

export function unwrapAnimetsuProxy(rawUrl: string): {
  url: string;
  ref: string;
  origin: string;
} {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { url: "", ref: "", origin: "" };
  const abs = trimmed.startsWith("/")
    ? `https://api.animetsu.site${trimmed}`
    : trimmed;
  const qIdx = abs.indexOf("?");
  if (qIdx < 0 || !/\/proxy\?/i.test(abs.slice(0, qIdx + 1))) {
    return { url: abs, ref: "", origin: "" };
  }
  let innerUrl = "";
  let ref = "";
  let origin = "";
  const query = abs.slice(qIdx + 1).split("#")[0];
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).toLowerCase();
    const rawVal = part.slice(eq + 1).replace(/\+/g, " ");
    let val = rawVal;
    try {
      val = decodeURIComponent(rawVal);
    } catch {
      val = rawVal;
    }
    if (k === "url" && /^https?:\/\//i.test(val)) innerUrl = val;
    else if (k === "ref" && val) ref = val;
    else if (k === "origin" && val) origin = val;
  }
  return innerUrl
    ? { url: innerUrl, ref, origin }
    : { url: abs, ref, origin };
}

export function siteHeaders(providerContext: ProviderContext): Record<string, string> {
  return {
    "User-Agent": providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
    Accept: "application/json, text/plain, */*",
    Referer: `${SITE_ORIGIN}/`,
    Origin: SITE_ORIGIN,
  };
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

export function encodeRef(ref: AnimetsuRef): string {
  return `animetsu_ref:${encodeBase64(JSON.stringify(ref))}`;
}

export function decodeRef(link: string): AnimetsuRef | null {
  if (link.startsWith("animetsu_ref:")) {
    try {
      return JSON.parse(
        decodeBase64(link.slice("animetsu_ref:".length)),
      ) as AnimetsuRef;
    } catch {
      return null;
    }
  }
  const m = link.match(/\/anime\/(\d+)/) || link.match(/(\d+)/);
  if (m) {
    return { id: parseInt(m[1], 10) };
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
  if (/^(?:default|def\d*|und)$/i.test(low)) return "";
  return s;
}

export function parseMasterPlaylist(
  playlistText: string,
  playlistUrl: string,
  durationSec?: number,
): {
  topQuality: string;
  safeQuality: string;
  firstVariantUrl: string;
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
  let hasSubOr1080 = false;
  let firstVariantUrl = "";
  let expectVariantUri = false;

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
        const uriPath = uri.split("?")[0].toLowerCase();
        // Skip HLS subtitle playlists (.m3u8) from external downloader list
        if (uri && !uriPath.endsWith(".m3u8") && !subSeen.has(uri)) {
          subSeen.add(uri);
          const title = nameM?.[1] || langM?.[1] || "Subtitles";
          subtitles.push({
            title,
            language: (langM?.[1] || title).slice(0, 8),
            type: uriPath.endsWith(".srt")
              ? "application/x-subrip"
              : uriPath.endsWith(".ttml")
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
      if (h > 0 && h <= 1120) hasSubOr1080 = true;
      expectVariantUri = true;
      continue;
    }

    if (expectVariantUri && !line.startsWith("#")) {
      expectVariantUri = false;
      if (!firstVariantUrl) {
        firstVariantUrl = resolvePlaylistUrl(playlistUrl, line);
      }
    }
  }

  let topQuality = "1080";
  if (topHeight >= 1800) topQuality = "2160";
  else if (topHeight >= 900) topQuality = "1080";
  else if (topHeight >= 600) topQuality = "720";
  else if (topHeight >= 400) topQuality = "480";
  else if (topHeight > 0) topQuality = "360";

  // Keep adaptive HLS streams that include <=1080p renditions from being demoted by 1080p device caps
  const safeQuality =
    topHeight >= 1800 && hasSubOr1080 ? "1080" : topQuality;

  let estimatedSize = "";
  if (maxBandwidth > 0 && durationSec && durationSec > 60) {
    const f = formatBytes((maxBandwidth * durationSec) / 8);
    if (f) estimatedSize = `~${f}`;
  }

  return {
    topQuality,
    safeQuality,
    firstVariantUrl,
    maxBandwidth,
    estimatedSize,
    audioLanguages: Array.from(audioSet),
    subtitles,
  };
}

export async function queryAniListGraphQL<T>(
  query: string,
  variables: Record<string, unknown>,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<T | null> {
  try {
    const res = await providerContext.axios.post<{ data?: T }>(
      GRAPHQL_URL,
      { query, variables },
      {
        headers: {
          "User-Agent":
            providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        timeout: 8000,
        signal,
      },
    );
    const parsed =
      typeof res.data === "string"
        ? (JSON.parse(res.data) as { data?: T })
        : res.data;
    return parsed?.data || null;
  } catch {
    return null;
  }
}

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
      // Retry without episodeLength
    }
  }
  return [];
}

export function unpackPacker(html: string): string {
  const m = html.match(
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\(\s*'([\s\S]*?)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\(['"]\|['"]\)/,
  );
  if (!m) return "";
  const payload = m[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  const radix = parseInt(m[2], 10);
  const count = parseInt(m[3], 10);
  const symtab = m[4].split("|");
  if (!Number.isFinite(radix) || !Number.isFinite(count)) return "";

  const encodeToken = (c: number): string => {
    const prefix = c < radix ? "" : encodeToken(Math.floor(c / radix));
    const rem = c % radix;
    const digit =
      rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
    return prefix + digit;
  };

  const dict: Record<string, string> = {};
  for (let c = count - 1; c >= 0; c--) {
    const tok = encodeToken(c);
    dict[tok] = symtab[c] || tok;
  }
  return payload.replace(/\b\w+\b/g, (w) => dict[w] || w);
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

function isCloudflareChallenge(html: string, status = 200): boolean {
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

let pendingKwikWafPromise: Promise<{
  cookies: string;
  userAgent: string;
}> | null = null;

/**
 * Resolves a Pahe wrapper link (`pahe.nekostream.site/<id>` -> `testpahe` -> `kwik.cx/f/<id>`)
 * into a direct MP4 download URL, clearing Cloudflare once via openWebView when needed.
 */
export async function resolvePaheKwikDownload(
  paheUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ mp4Url: string; size?: string; headers?: Record<string, string> } | null> {
  const { axios, commonHeaders, kvStore, openWebView } = providerContext;
  const idMatch = paheUrl.match(/\/([a-zA-Z0-9_-]+)\/?$/);
  if (!idMatch?.[1]) return null;
  const gateUrl = `https://testpahe.nekostream.site/${idMatch[1]}`;

  let kwikUrl = "";
  try {
    const gateRes = await axios.get<string>(gateUrl, {
      headers: {
        ...commonHeaders,
        Referer: "https://pahe.nekostream.site/",
      },
      maxRedirects: 0,
      validateStatus: (s: number) => s >= 200 && s < 400,
      timeout: 6000,
      signal,
    } as Parameters<typeof axios.get>[1]);
    const hdrs = (gateRes as { headers?: Record<string, string> })?.headers;
    const loc = hdrs?.location || hdrs?.Location || "";
    if (/kwik\./i.test(loc)) {
      kwikUrl = loc;
    }
  } catch {
    return null;
  }
  if (!kwikUrl) return null;

  const readSession = async () => ({
    cookie: await getSetting<string>(providerContext, "kwik_cf_cookie", ""),
    ua: await getSetting<string>(providerContext, "kwik_cf_ua", ""),
  });

  const buildKwikHeaders = (cookie?: string, ua?: string): Record<string, string> => {
    const h: Record<string, string> = {
      "User-Agent": ua || commonHeaders["User-Agent"] || "Mozilla/5.0",
      Accept: "text/html,application/xhtml+xml,*/*",
      Referer: "https://pahe.nekostream.site/",
    };
    if (cookie) h.Cookie = cookie;
    return h;
  };

  const tryFetchKwik = async (cookie?: string, ua?: string) => {
    const reqHeaders = buildKwikHeaders(cookie, ua);
    try {
      const res = await axios.get<string>(kwikUrl, {
        headers: reqHeaders,
        timeout: 7000,
        signal,
      });
      return {
        html: String(res.data || ""),
        status: (res as { status?: number }).status ?? 200,
        reqHeaders,
      };
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })
        ?.response;
      return {
        html: typeof resp?.data === "string" ? resp.data : "",
        status: resp?.status ?? 0,
        reqHeaders,
      };
    }
  };

  const session = await readSession();
  let page = await tryFetchKwik(session.cookie, session.ua);

  if (
    isCloudflareChallenge(page.html, page.status) &&
    typeof openWebView === "function"
  ) {
    if (!pendingKwikWafPromise) {
      pendingKwikWafPromise = (async () => {
        const result = await openWebView(kwikUrl, {
          title: "Kwik Download Verification",
          description:
            "Complete Cloudflare verification once to unlock direct MP4 downloads",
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
          if (solvedCookie) await kvStore.set("kwik_cf_cookie", solvedCookie);
          if (solvedUa) await kvStore.set("kwik_cf_ua", solvedUa);
        }
        return { cookies: solvedCookie, userAgent: solvedUa };
      })().finally(() => {
        pendingKwikWafPromise = null;
      });
    }
    try {
      const waf = await pendingKwikWafPromise;
      page = await tryFetchKwik(waf.cookies, waf.userAgent);
    } catch {
      return null;
    }
  }

  if (!page.html || isCloudflareChallenge(page.html, page.status)) {
    return null;
  }

  const sizeM = page.html.match(/(\d+(?:\.\d+)?\s*(?:MB|GB))\b/i);
  const unpacked = unpackPacker(page.html) || page.html;
  const actionM = unpacked.match(/action=["'](https?:\/\/kwik\.[^"']+\/d\/[^"']+)["']/i);
  const tokenM = unpacked.match(/name=["']_token["']\s+value=["']([^"']+)["']/i);
  if (!actionM?.[1] || !tokenM?.[1]) return null;

  try {
    const postRes = await axios.post<string>(
      actionM[1],
      `_token=${encodeURIComponent(tokenM[1])}`,
      {
        headers: {
          ...page.reqHeaders,
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: extractOrigin(kwikUrl) || "https://kwik.cx",
          Referer: kwikUrl,
        },
        maxRedirects: 0,
        validateStatus: (s: number) => s >= 200 && s < 400,
        timeout: 7000,
        signal,
      } as Parameters<typeof axios.post>[2],
    );
    const hdrs = (postRes as { headers?: Record<string, string> })?.headers;
    const mp4Url = hdrs?.location || hdrs?.Location || "";
    if (/^https?:\/\//i.test(mp4Url)) {
      return {
        mp4Url,
        size: sizeM?.[1],
        headers: {
          "User-Agent": page.reqHeaders["User-Agent"],
          Referer: kwikUrl,
        },
      };
    }
  } catch {
    return null;
  }
  return null;
}
