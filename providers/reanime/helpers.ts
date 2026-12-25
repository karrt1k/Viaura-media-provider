import { ProviderContext, SkipInterval, TextTracks } from "../types";

export const REANIME_MIRRORS = [
  "https://reanime.cz",
  "https://reanime.wtf",
  "https://reanime.bz",
  "https://reanime.to",
];

export const STREAM_API_BASE = "https://api.animetsu.site/v2/api/anime";
export const STREAM_SITE_ORIGIN = "https://animetsu.site";
export const FLIXCLOUD_ORIGIN = "https://flixcloud.cc";

let cachedWorkingMirror = "https://reanime.cz";

export interface ReanimeRef {
  slug: string;
  id: number;
  malId?: number;
  title?: string;
  ep?: number;
  dur?: number;
  hasSub?: boolean;
  hasDub?: boolean;
}

export interface ReanimeTitleObj {
  english?: string | null;
  romaji?: string | null;
  native?: string | null;
  user_preferred?: string | null;
}

export interface ReanimeCoverObj {
  extra_large?: string | null;
  large?: string | null;
  medium?: string | null;
}

export interface ReanimeAnimeItem {
  anime_id: string;
  anilist_id?: number | null;
  mal_id?: number | null;
  imdb_id?: string | null;
  themoviedb_id?: number | null;
  title?: ReanimeTitleObj | null;
  type?: string | null;
  format?: string | null;
  status?: string | null;
  description?: string | null;
  season?: string | null;
  season_year?: number | null;
  episodes?: number | null;
  episodes_total?: number | null;
  episode?: number | null;
  duration?: string | number | null;
  cover_image?: ReanimeCoverObj | null;
  banner_image?: string | null;
  genres?: string[] | null;
  average_score?: number | null;
  mal_score?: number | null;
  subbed?: number | null;
  dubbed?: number | null;
  rating?: string | null;
  studios?: { id?: number; is_main?: boolean; name?: string | null }[] | null;
  characters?: {
    name?: { full?: string | null; native?: string | null } | null;
    role?: string | null;
    voice_actors?: { name?: { full?: string | null } | null }[] | null;
  }[] | null;
  relations?: {
    anime_id?: string;
    format?: string | null;
    relation_type?: string | null;
    season?: string | null;
    season_year?: number | null;
    title?: ReanimeTitleObj | null;
    cover_image?: ReanimeCoverObj | null;
  }[] | null;
  artworks?: { type?: string; img?: string }[] | null;
  can_watch?: boolean;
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

export async function getMirrorList(
  providerContext: ProviderContext,
): Promise<string[]> {
  const [override, preferred] = await Promise.all([
    getSetting<string>(providerContext, "baseUrlOverride", ""),
    getSetting<string>(providerContext, "preferredDomain", "auto"),
  ]);
  const out: string[] = [];
  const push = (u: string) => {
    const clean = String(u || "")
      .trim()
      .replace(/\/+$/, "");
    if (clean && /^https?:\/\//i.test(clean) && !out.includes(clean)) {
      out.push(clean);
    }
  };
  if (override) push(override);
  if (preferred && preferred !== "auto") push(preferred);
  push(cachedWorkingMirror);
  for (const m of REANIME_MIRRORS) push(m);
  return out;
}

export async function getPrimaryBase(
  providerContext: ProviderContext,
): Promise<string> {
  const mirrors = await getMirrorList(providerContext);
  return mirrors[0] || "https://reanime.cz";
}

export function extractOrigin(url: string): string {
  const m = url.match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : "";
}

export function reanimeHeaders(
  providerContext: ProviderContext,
  baseOrigin: string,
): Record<string, string> {
  return {
    "User-Agent": providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
    Accept: "application/json, text/plain, */*",
    Referer: `${baseOrigin}/`,
    Origin: baseOrigin,
  };
}

export function streamSiteHeaders(
  providerContext: ProviderContext,
): Record<string, string> {
  return {
    "User-Agent": providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
    Accept: "application/json, text/plain, */*",
    Referer: `${STREAM_SITE_ORIGIN}/`,
    Origin: STREAM_SITE_ORIGIN,
  };
}

export async function reanimeFetchJson<T>(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  timeoutMs = 7000,
): Promise<{ data: T; base: string } | null> {
  const mirrors = await getMirrorList(providerContext);
  const rel = path.startsWith("/") ? path : `/${path}`;
  for (const base of mirrors) {
    try {
      const res = await providerContext.axios.get<T>(`${base}${rel}`, {
        headers: reanimeHeaders(providerContext, base),
        timeout: timeoutMs,
        signal,
      });
      const parsed =
        typeof res.data === "string" ? (JSON.parse(res.data) as T) : res.data;
      if (parsed && typeof parsed === "object") {
        cachedWorkingMirror = base;
        return { data: parsed, base };
      }
    } catch {
      // Try next mirror
    }
  }
  return null;
}

export function decodeSvelteKitDevalue(arr: unknown[]): unknown {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const cache = new Map<number, unknown>();
  const rev = (idx: unknown): unknown => {
    if (typeof idx !== "number") return idx;
    if (idx === -1) return undefined;
    if (idx === -2) return null;
    if (idx < 0) return idx;
    if (cache.has(idx)) return cache.get(idx);
    const val = arr[idx];
    if (val === null || typeof val !== "object") return val;
    if (Array.isArray(val)) {
      if (val[0] === "Date" && val.length === 2) return val[1];
      if (val[0] === "Set") return val.slice(1).map(rev);
      if (val[0] === "Map") {
        const obj: Record<string, unknown> = {};
        cache.set(idx, obj);
        for (let i = 1; i < val.length; i += 2) {
          obj[String(rev(val[i]))] = rev(val[i + 1]);
        }
        return obj;
      }
      const out: unknown[] = [];
      cache.set(idx, out);
      for (const item of val) out.push(rev(item));
      return out;
    }
    const out: Record<string, unknown> = {};
    cache.set(idx, out);
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = rev(v);
    }
    return out;
  };
  return rev(0);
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

export function encodeRef(ref: ReanimeRef): string {
  return `reanime_ref:${encodeBase64(JSON.stringify(ref))}`;
}

export function decodeRef(link: string): ReanimeRef | null {
  if (link.startsWith("reanime_ref:")) {
    try {
      return JSON.parse(
        decodeBase64(link.slice("reanime_ref:".length)),
      ) as ReanimeRef;
    } catch {
      return null;
    }
  }
  const m = link.match(/\/(?:anime|watch)\/([^/?#]+)/);
  if (m) return { slug: m[1], id: 0 };
  if (/^[a-z0-9-]+$/i.test(link.trim())) {
    return { slug: link.trim(), id: 0 };
  }
  return null;
}

export function pickTitle(t?: ReanimeTitleObj | null, fallback = "Anime"): string {
  return (
    t?.english?.trim() ||
    t?.user_preferred?.trim() ||
    t?.romaji?.trim() ||
    t?.native?.trim() ||
    fallback
  );
}

export function pickCover(c?: ReanimeCoverObj | null): string {
  return c?.extra_large || c?.large || c?.medium || "";
}

export function parseDurationMin(d?: string | number | null): number {
  if (typeof d === "number" && Number.isFinite(d) && d > 0) return d;
  const s = String(d || "");
  const hM = s.match(/(\d+)\s*h/i);
  const mM = s.match(/(\d+)\s*m/i);
  if (hM || mM) {
    return (hM ? parseInt(hM[1], 10) * 60 : 0) + (mM ? parseInt(mM[1], 10) : 0);
  }
  const n = parseInt(s.replace(/[^\d]/g, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : 24;
}

export function cleanHtml(s?: string | null): string {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export function normalizeLangName(raw: string): string {
  const s = raw.replace(/\s*\([^)]*\)/g, "").trim();
  const low = s.toLowerCase();
  if (low === "jpn" || low === "ja" || /japanese|nihongo/i.test(s)) {
    return "Japanese";
  }
  if (low === "eng" || low === "en" || /english/i.test(s)) return "English";
  if (low === "hin" || low === "hi" || /hindi/i.test(s)) return "Hindi";
  if (low === "tam" || low === "ta" || /tamil/i.test(s)) return "Tamil";
  if (low === "tel" || low === "te" || /telugu/i.test(s)) return "Telugu";
  if (low === "spa" || low === "es" || /spanish|espanol|latin/i.test(s)) {
    return "Spanish";
  }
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

export function resolvePlaylistUrl(
  baseUrl: string,
  relativeOrAbs: string,
): string {
  const t = relativeOrAbs.trim();
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("//")) return `https:${t}`;
  const origin = extractOrigin(baseUrl);
  if (t.startsWith("/")) return `${origin}${t}`;
  const cleanBase = baseUrl.split("?")[0].split("#")[0];
  const lastSlash = cleanBase.lastIndexOf("/");
  const dir =
    lastSlash >= 0 ? cleanBase.slice(0, lastSlash + 1) : `${origin}/`;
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
      // Ignore skip lookup failure
    }
  }
  return [];
}

export async function fetchFlixcloudChapters(
  anilistId: number,
  malId: number,
  ep: number,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<SkipInterval[]> {
  if ((!anilistId && !malId) || ep <= 0) return [];
  try {
    const malParam = malId > 0 ? `?mal=${malId}` : "";
    const flixRes = await reanimeFetchJson<{
      success?: boolean;
      servers?: { dataLink?: string }[];
    }>(
      `/api/flix/${anilistId || 0}/${ep}${malParam}`,
      providerContext,
      signal,
      5000,
    );
    const firstEmbed = flixRes?.data?.servers?.[0]?.dataLink;
    if (!firstEmbed) return [];
    const m = firstEmbed.match(/\/e\/([^/?#]+)(?:\?(.*))?$/);
    if (!m) return [];
    const qs = m[2] ? `?${m[2]}` : "";
    const fcUrl = `${FLIXCLOUD_ORIGIN}/e/${m[1]}/__data.json${qs}`;
    const fcRes = await providerContext.axios.get<{
      nodes?: { type?: string; data?: unknown[] }[];
    }>(fcUrl, {
      headers: {
        "User-Agent":
          providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
        Accept: "application/json",
        Referer: `${flixRes.base}/`,
      },
      timeout: 5000,
      signal,
    });
    const fcJson =
      typeof fcRes.data === "string"
        ? (JSON.parse(fcRes.data) as {
            nodes?: { type?: string; data?: unknown[] }[];
          })
        : fcRes.data;
    const node = fcJson?.nodes?.[3];
    if (!node || !Array.isArray(node.data)) return [];
    const decoded = decodeSvelteKitDevalue(node.data) as {
      chapters?: { start?: number; end?: number; title?: string }[];
      intro_chapter?: { start?: number; end?: number; title?: string } | null;
      outro_chapter?: { start?: number; end?: number; title?: string } | null;
    } | null;
    if (!decoded) return [];

    const out: SkipInterval[] = [];
    const push = (c?: { start?: number; end?: number; title?: string } | null) => {
      if (!c) return;
      const from = Math.round(Number(c.start));
      const to = Math.round(Number(c.end));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
      const rawT = String(c.title || "").trim();
      const title = /opening|\bop\b/i.test(rawT)
        ? "Intro"
        : /ending|\bed\b|outro/i.test(rawT)
          ? "Outro"
          : rawT || "Chapter";
      out.push({ title, from, to });
    };
    push(decoded.intro_chapter);
    push(decoded.outro_chapter);
    for (const c of decoded.chapters || []) {
      if (/opening|ending|intro|outro|recap/i.test(String(c?.title || ""))) {
        push(c);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function resolvePaheKwikDownload(
  paheUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{
  mp4Url: string;
  size: string;
  headers: Record<string, string>;
} | null> {
  try {
    const ua = providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0";
    const paheRes = await providerContext.axios.get<string>(paheUrl, {
      headers: { "User-Agent": ua, Referer: "https://animepahe.si/" },
      timeout: 7000,
      signal,
    });
    const paheHtml = String(paheRes.data || "");
    const kwikM = paheHtml.match(/href="(https:\/\/kwik\.[^"]+\/f\/[^"]+)"/i);
    if (!kwikM) return null;
    const kwikUrl = kwikM[1];
    const sizeM = paheHtml.match(/(\d+(?:\.\d+)?\s*(?:MB|GB))/i);

    const kwikRes = await providerContext.axios.get<string>(kwikUrl, {
      headers: { "User-Agent": ua, Referer: paheUrl },
      timeout: 7000,
      signal,
    });
    const kwikHtml = String(kwikRes.data || "");
    const setCookieHeader = kwikRes.headers?.["set-cookie"] as
      | string
      | string[]
      | undefined;
    const cookieStr = Array.isArray(setCookieHeader)
      ? setCookieHeader.map((c: string) => c.split(";")[0]).join("; ")
      : typeof setCookieHeader === "string"
        ? setCookieHeader
            .split(",")
            .map((c: string) => c.trim().split(";")[0])
            .join("; ")
        : "";

    const actionM = kwikHtml.match(
      /<form[^>]+action="(https:\/\/kwik\.[^"]+\/d\/[^"]+)"/i,
    );
    const tokenM = kwikHtml.match(/name="_token"\s+value="([^"]+)"/i);
    if (!actionM || !tokenM) return null;

    const postRes = await providerContext.axios.post<string>(
      actionM[1],
      `_token=${encodeURIComponent(tokenM[1])}`,
      {
        headers: {
          "User-Agent": ua,
          Referer: kwikUrl,
          "Content-Type": "application/x-www-form-urlencoded",
          ...(cookieStr ? { Cookie: cookieStr } : {}),
        },
        maxRedirects: 0,
        validateStatus: (s: number) => s >= 200 && s < 400,
        timeout: 7000,
        signal,
      },
    );

    const loc =
      postRes.headers?.location ||
      String(postRes.data || "").match(/href="(https:\/\/[^"]+\.mp4[^"]*)"/i)?.[1];
    if (!loc || !/^https?:\/\//i.test(loc)) return null;

    return {
      mp4Url: loc,
      size: sizeM ? sizeM[1] : "",
      headers: {
        "User-Agent": ua,
        Referer: "https://kwik.cx/",
      },
    };
  } catch {
    return null;
  }
}
