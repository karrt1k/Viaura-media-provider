import { ProviderContext, SkipInterval, TextTracks } from "../types";

export const DEFAULT_BASE_URL = "https://m1.multimovies.bar";
export const DEFAULT_ALLOWED_RESOLUTIONS = ["2160", "1080", "720", "480"];

export interface MultiMoviesBundle {
  pageUrl: string;
  title: string;
  imdbId?: string;
  tmdbId?: string;
  durationSec?: number;
  season?: number;
  episode?: number;
  servers: { name: string; url: string }[];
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
  return DEFAULT_BASE_URL;
}

export function extractOrigin(url: string): string {
  const m = url.match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : "";
}

export function normalizeUrl(
  href: string | undefined,
  baseUrl: string,
): string {
  if (!href) return "";
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("javascript:")) {
    return "";
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return `${extractOrigin(baseUrl) || baseUrl}${trimmed}`;
  return `${baseUrl.replace(/\/+$/, "")}/${trimmed}`;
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

export function buildPaginatedUrl(
  baseUrl: string,
  filter: string,
  page: number,
): string {
  const p = Math.max(1, page || 1);
  const full = normalizeUrl(filter || "/catalog?sort=latest", baseUrl);
  if (p === 1) return full;
  const sep = full.includes("?") ? "&" : "?";
  if (/[?&]page=\d+/i.test(full)) {
    return full.replace(/([?&]page=)\d+/i, `$1${p}`);
  }
  return `${full}${sep}page=${p}`;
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

export function encodeBundle(bundle: MultiMoviesBundle): string {
  return `mm_bundle:${encodeBase64(JSON.stringify(bundle))}`;
}

export function decodeBundle(link: string): MultiMoviesBundle | null {
  if (!link.startsWith("mm_bundle:")) return null;
  try {
    return JSON.parse(
      decodeBase64(link.slice("mm_bundle:".length)),
    ) as MultiMoviesBundle;
  } catch {
    return null;
  }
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

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

export function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*\|\s*MultiMovies\s*$/i, "")
    .replace(/\s*-\s*Watch Full Movie(?:\s+HD)?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeLangName(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const low = s.toLowerCase();
  if (low === "hi" || low === "hin" || /हिन्दी|hindi/i.test(s)) return "Hindi";
  if (low === "en" || low === "eng" || /english/i.test(s)) return "English";
  if (low === "ta" || low === "tam" || /tamil/i.test(s)) return "Tamil";
  if (low === "te" || low === "tel" || /telugu/i.test(s)) return "Telugu";
  if (low === "ml" || low === "mal" || /malayalam/i.test(s)) return "Malayalam";
  if (low === "kn" || low === "kan" || /kannada/i.test(s)) return "Kannada";
  if (low === "ja" || low === "jpn" || /japanese/i.test(s)) return "Japanese";
  if (low === "ko" || low === "kor" || /korean/i.test(s)) return "Korean";
  if (low === "de" || low === "ger" || low === "deu" || /german/i.test(s)) {
    return "German";
  }
  if (low === "ru" || low === "rus" || /russian|рус/i.test(s)) return "Russian";
  if (low === "es" || low === "spa" || /spanish/i.test(s)) return "Spanish";
  if (low === "fr" || low === "fre" || low === "fra" || /french/i.test(s)) {
    return "French";
  }
  if (/^def\d*$/i.test(low) || /^und$/i.test(low)) return "";
  return s.replace(/\s*\([^)]*\)\s*/g, "").trim();
}

export interface ParsedMasterPlaylist {
  topQuality: string;
  maxBandwidth: number;
  estimatedSize: string;
  audioLanguages: string[];
  subtitles: TextTracks;
  variants: { quality: string; bandwidth: number; uri: string }[];
}

export function parseMasterPlaylist(
  playlistText: string,
  playlistUrl: string,
  durationSec?: number,
): ParsedMasterPlaylist {
  const lines = playlistText.split(/\r?\n/);
  const audioSet = new Set<string>();
  const subSeen = new Set<string>();
  const subtitles: TextTracks = [];
  const variants: { quality: string; bandwidth: number; uri: string }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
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
        if (uri && /\.(?:vtt|srt|ttml)(?:\?|$)/i.test(uri) && !subSeen.has(uri)) {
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
      const bwM = line.match(/\bBANDWIDTH=(\d+)/i);
      const resM = line.match(/\bRESOLUTION=\d+x(\d+)/i);
      const bandwidth = bwM ? parseInt(bwM[1], 10) : 0;
      const h = resM ? parseInt(resM[1], 10) : 0;
      let quality = "1080";
      if (h >= 1800) quality = "2160";
      else if (h >= 900) quality = "1080";
      else if (h >= 600) quality = "720";
      else if (h >= 400) quality = "480";
      else if (h > 0) quality = "360";
      else if (bandwidth > 3500000) quality = "1080";
      else if (bandwidth > 1400000) quality = "720";
      else if (bandwidth > 0) quality = "480";

      const nextLine = (lines[i + 1] || "").trim();
      if (nextLine && !nextLine.startsWith("#")) {
        variants.push({
          quality,
          bandwidth,
          uri: resolvePlaylistUrl(playlistUrl, nextLine),
        });
      }
    }
  }

  variants.sort((a, b) => parseInt(b.quality, 10) - parseInt(a.quality, 10) || b.bandwidth - a.bandwidth);
  const topQuality = variants[0]?.quality || "1080";
  const maxBandwidth = variants.reduce((mx, v) => Math.max(mx, v.bandwidth), 0);
  let estimatedSize = "";
  if (maxBandwidth > 0 && durationSec && durationSec > 60) {
    const bytes = (maxBandwidth * durationSec) / 8;
    const formatted = formatBytes(bytes);
    if (formatted) estimatedSize = `~${formatted}`;
  }

  return {
    topQuality,
    maxBandwidth,
    estimatedSize,
    audioLanguages: Array.from(audioSet),
    subtitles,
    variants,
  };
}

export async function fetchIntroDbSkip(
  tmdbId: string | undefined,
  mediaType: "movie" | "tv",
  season: number | undefined,
  episode: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  imdbId?: string,
): Promise<SkipInterval[]> {
  const queries: string[] = [];
  if (tmdbId) {
    let q = `tmdb_id=${encodeURIComponent(tmdbId)}`;
    if (mediaType === "tv" && season && episode) {
      q += `&season=${season}&episode=${episode}`;
    }
    queries.push(q);
  }
  if (imdbId && /^tt\d+/i.test(imdbId)) {
    let q = `imdb_id=${encodeURIComponent(imdbId)}`;
    if (mediaType === "tv" && season && episode) {
      q += `&season=${season}&episode=${episode}`;
    }
    queries.push(q);
  }
  if (queries.length === 0) return [];

  for (const q of queries) {
    try {
      const url = `https://api.theintrodb.org/v3/media?${q}`;
      const res = await providerContext.axios.get<{
        intro?: { start_ms?: number; end_ms?: number | null }[];
        recap?: { start_ms?: number; end_ms?: number | null }[];
        credits?: { start_ms?: number; end_ms?: number | null }[];
      }>(url, { timeout: 3500, signal });
      const data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      const skips: SkipInterval[] = [];
      const pushAll = (
        items: { start_ms?: number; end_ms?: number | null }[] | undefined,
        title: string,
      ) => {
        if (!Array.isArray(items)) return;
        for (const it of items) {
          const from = Math.round((it.start_ms || 0) / 1000);
          const to = it.end_ms ? Math.round(it.end_ms / 1000) : 0;
          if (to > from && to - from >= 5) {
            skips.push({ title, from, to });
          }
        }
      };
      pushAll(data?.recap, "Recap");
      pushAll(data?.intro, "Intro");
      pushAll(data?.credits, "Credits");
      if (skips.length > 0) return skips;
    } catch {
      // Try next ID lookup or return empty
    }
  }
  return [];
}
