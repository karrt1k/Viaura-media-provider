import { ProviderContext, SkipInterval } from "../types";

export const DEFAULT_BASE_URL = "https://movienation.mom";

export const DEFAULT_ALLOWED_RESOLUTIONS = ["2160", "1080", "720", "480"];

export interface QualityArchiveLink {
  quality: string;
  qualityLabel: string;
  size: string;
  archiveUrl: string;
  directUrl?: string;
  vcloudUrl?: string;
  gdflixUrl?: string;
  imdbId?: string;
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
  if (trimmed.startsWith("/")) return `${baseUrl}${trimmed}`;
  return `${baseUrl}/${trimmed}`;
}

export function buildPaginatedUrl(
  baseUrl: string,
  filter: string,
  page: number,
): string {
  const p = Math.max(1, page || 1);
  if (!filter || filter === "/") {
    return p === 1 ? `${baseUrl}/` : `${baseUrl}/page/${p}/`;
  }
  const full = normalizeUrl(filter, baseUrl);
  if (p === 1) return full;

  const qIdx = full.indexOf("?");
  if (qIdx >= 0) {
    const pathPart = full.slice(0, qIdx).replace(/\/+$/, "");
    const queryPart = full.slice(qIdx);
    return `${pathPart}/page/${p}/${queryPart}`;
  }
  return `${full.replace(/\/+$/, "")}/page/${p}/`;
}

export function isMovieNationSourceHref(href: string): boolean {
  return (
    /(?:\/\/|\.)bollydrive\./i.test(href) &&
    (/\/file\//i.test(href) ||
      /\/episodes\//i.test(href) ||
      /\/archives\//i.test(href) ||
      /\/genxfm/i.test(href))
  );
}

export function parseQualityAndSize(text: string): {
  quality: string;
  qualityLabel: string;
  size: string;
} {
  const clean = text.replace(/\s+/g, " ").trim();

  const resMatch = clean.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
  let quality = "1080";
  let qualityLabel = "1080p";
  if (resMatch) {
    const r = resMatch[1].toLowerCase();
    if (r === "4k" || r === "2160p") {
      quality = "2160";
      qualityLabel = /4k/i.test(clean) ? "2160p 4K" : "2160p";
    } else {
      quality = r.replace("p", "");
      qualityLabel = `${quality}p`;
    }
  }
  if (/hevc|10bit/i.test(clean) && !qualityLabel.includes("HEVC")) {
    qualityLabel = `${qualityLabel} HEVC`;
  }

  const sizeMatch = clean.match(
    /(?:\[|\b)(\d+(?:\.\d+)?\s*(?:MB|GB)(?:\s*\/\s*E)?)(?:\]|\b)/i,
  );
  const size = sizeMatch ? sizeMatch[1].replace(/\s+/g, " ").trim() : "";

  return { quality, qualityLabel, size };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

export function decodeBase64(input: string): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  const clean = input
    .replace(/[\r\n\s]/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = chars.indexOf(clean[i] || "=");
    const c2 = chars.indexOf(clean[i + 1] || "=");
    const c3 = chars.indexOf(clean[i + 2] || "=");
    const c4 = chars.indexOf(clean[i + 3] || "=");
    if (c1 < 0 || c2 < 0) break;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0 && c3 < 64) {
      bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    }
    if (c4 >= 0 && c4 < 64) {
      bytes.push(((c3 & 3) << 6) | c4);
    }
  }
  try {
    let pct = "";
    for (const b of bytes) {
      pct += `%${b.toString(16).padStart(2, "0")}`;
    }
    return decodeURIComponent(pct);
  } catch {
    return bytes.map((b) => String.fromCharCode(b)).join("");
  }
}

export function cleanPostTitle(raw: string): string {
  return raw
    .replace(/^Download\s+/i, "")
    .replace(/\s*\|\s*MoviesNation\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractBaseSeriesTitle(rawTitle: string): string {
  let t = cleanPostTitle(rawTitle);
  t = t
    .replace(/\s*\(?\[?(?:19|20)\d{2}(?:[-–](?:19|20)\d{2})?\]?\)?.*$/i, "")
    .replace(/\s*[\(\[]?\b(?:Season|S)\s*0*\d+.*$/i, "")
    .replace(/\s*\|\s*.*$/, "")
    .trim();
  return t || cleanPostTitle(rawTitle);
}

export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function extractSeasonSortInfo(title: string): {
  seasonNum: number;
  partNum: number;
  label: string;
} {
  const sRange = title.match(/\bSeason\s*(\d+)\s*[-–&]\s*(\d+)\b/i);
  if (sRange) {
    return {
      seasonNum: parseInt(sRange[1], 10) || 1,
      partNum: 0,
      label: `Season ${sRange[1]} - ${sRange[2]}`,
    };
  }

  const sMatch =
    title.match(/\bSeason\s*(\d+)\b/i) ||
    title.match(/\bComplete\s+Season\s*(\d+)\b/i) ||
    title.match(/\bS(\d{1,2})(?:E\d+|\b)/i);
  const seasonNum = sMatch ? parseInt(sMatch[1], 10) || 1 : 1;

  const pMatch =
    title.match(/\b(?:Part|Vol\.?|Volume)\s*(\d+)\b/i) ||
    title.match(/\bP[- ]?(\d+)\b/i);
  const partNum = pMatch ? parseInt(pMatch[1], 10) || 0 : 0;

  const label =
    partNum > 0
      ? `Season ${seasonNum} (Part ${partNum})`
      : `Season ${seasonNum}`;
  return { seasonNum, partNum, label };
}

export interface CollectedSourceLink {
  text: string;
  url: string;
  headingHint: string;
}

export function collectPageSourceLinks(
  cheerio: ProviderContext["cheerio"],
  html: string,
): CollectedSourceLink[] {
  const $ = cheerio.load(html);
  const results: CollectedSourceLink[] = [];
  const seen = new Set<string>();

  $("main.page-body a[href], article a[href]").each((_, el) => {
    const a = $(el);
    const href = (a.attr("href") || "").trim();
    if (!isMovieNationSourceHref(href) || seen.has(href)) return;
    seen.add(href);

    let txt = a.text().replace(/\s+/g, " ").trim();
    let headingHint = "";

    let cursor = a;
    for (let depth = 0; depth < 4 && cursor.length; depth++) {
      let prev = cursor.prev();
      let hops = 0;
      while (prev.length && hops < 12) {
        const headingEl = prev.is("h3, h4, h5")
          ? prev
          : prev.find("h3, h4, h5").last();
        const pt = (headingEl.length ? headingEl.text() : "")
          .replace(/\s+/g, " ")
          .trim();
        if (pt) {
          headingHint = pt;
          break;
        }
        prev = prev.prev();
        hops++;
      }
      if (headingHint) break;
      cursor = cursor.parent();
    }

    if (
      (/^download\s*now$/i.test(txt) ||
        !/(?:2160p|4k|1080p|720p|480p|360p)/i.test(txt)) &&
      headingHint
    ) {
      txt = /^download\s*now$/i.test(txt)
        ? headingHint
        : `${txt} • ${headingHint}`;
    }

    results.push({ text: txt, url: href, headingHint });
  });

  return results;
}

export function encodeBundle(
  prefix: "mv_bundle" | "ep_bundle" | "season_bundle",
  data: unknown,
): string {
  return `https://bollydrive.bond/?${prefix}=${encodeURIComponent(JSON.stringify(data))}`;
}

export function decodeBundle<T>(
  url: string,
  prefix: "mv_bundle" | "ep_bundle" | "season_bundle",
): T | null {
  const marker = `${prefix}=`;
  const idx = url.indexOf(marker);
  if (idx < 0) return null;
  let raw = url.slice(idx + marker.length);
  const amp = raw.indexOf("&");
  if (amp >= 0) raw = raw.slice(0, amp);
  try {
    return JSON.parse(decodeURIComponent(raw)) as T;
  } catch {
    return null;
  }
}

export async function fetchIntroDbSkipByImdb(
  imdbId: string | undefined,
  mediaType: "movie" | "tv",
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<SkipInterval[]> {
  if (!imdbId || !/^tt\d+/i.test(imdbId)) return [];
  try {
    const url = `https://api.theintrodb.org/v3/media?imdb_id=${encodeURIComponent(imdbId)}`;
    void mediaType;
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
        if (to > from && to - from >= 5) skips.push({ title, from, to });
      }
    };
    pushAll(data?.recap, "Recap");
    pushAll(data?.intro, "Intro");
    pushAll(data?.credits, "Credits");
    return skips;
  } catch {
    return [];
  }
}
