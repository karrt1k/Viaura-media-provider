import { ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://mangadot.net";
export const MANGADOT_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
export const MANGA_IMAGE_ACCEPT =
  "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";

export interface MdSearchItem {
  id: number;
  title?: string;
  title_romanized?: string | null;
  title_native?: string | null;
  photo?: string | null;
  banner_image?: string | null;
  genres?: string[] | null;
  status?: string | null;
  country_of_origin?: string | null;
  chapter_count?: number | null;
  latest_chapter_number?: number | string | null;
  year?: number | null;
  content_rating?: string | null;
  is_adult?: boolean;
  is_longstrip?: boolean;
  avg_rating?: number | string | null;
  rating?: number | string | null;
  description?: string | null;
}

export interface MdMangaDetail extends MdSearchItem {
  authors?: string | string[] | null;
  artists?: string | string[] | null;
  mal_id?: number | string | null;
  anilist_id?: number | string | null;
  chapter_languages?: string[] | null;
}

export interface MdChapterRow {
  id: number;
  chapter_number?: number | string | null;
  volume_number?: number | string | null;
  chapter_title?: string | null;
  language?: string | null;
  group_name?: string | null;
  scanlator_name?: string | null;
  page_count?: number | null;
  date_added?: string | null;
  source?: string | null;
}

export interface MdImageItem {
  url?: string;
  w?: number;
  h?: number;
  filename?: string;
}

export interface MdotRef {
  k: "m" | "l" | "c";
  id: number;
  lang?: string;
  order?: "asc" | "desc";
  ed?: string;
  s?: string;
  t?: string;
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  "zh-hk": "Chinese (Trad)",
  es: "Spanish",
  "es-la": "Spanish (LA)",
  "pt-br": "Portuguese (BR)",
  pt: "Portuguese",
  fr: "French",
  id: "Indonesian",
  de: "German",
  it: "Italian",
  ru: "Russian",
  ar: "Arabic",
  tr: "Turkish",
  vi: "Vietnamese",
  th: "Thai",
  pl: "Polish",
  uk: "Ukrainian",
  ca: "Catalan",
  el: "Greek",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  tl: "Filipino",
  ro: "Romanian",
  hu: "Hungarian",
  nl: "Dutch",
  cs: "Czech",
  sv: "Swedish",
  fi: "Finnish",
  da: "Danish",
  no: "Norwegian",
  bg: "Bulgarian",
  he: "Hebrew",
  all: "All Languages",
};

const LANGUAGE_PRIORITY = [
  "en",
  "hi",
  "ja",
  "ko",
  "zh",
  "zh-hk",
  "es",
  "es-la",
  "pt-br",
  "pt",
  "fr",
  "id",
];

const AD_IMAGE_RE =
  /(?:doubleclick|googlesyndication|adserver|analytics|pixel|spacer|blank\.gif|loading\.gif|1x1|favicon|discord-banner|telegram-banner)/i;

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
  const override = await getSetting<string>(
    providerContext,
    "baseUrlOverride",
    "",
  );
  const cleaned = override.trim().replace(/\/+$/, "");
  if (cleaned && /^https?:\/\//i.test(cleaned)) return cleaned;
  return DEFAULT_BASE_URL;
}

export async function getPreferredLanguage(
  providerContext: ProviderContext,
): Promise<string> {
  const lang = await getSetting<string>(
    providerContext,
    "preferredLanguage",
    "en",
  );
  return (lang || "en").toLowerCase();
}

export function encodeRef(ref: MdotRef): string {
  return `mdot:${JSON.stringify(ref)}`;
}

export function decodeRef(raw: string | undefined | null): MdotRef | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("mdot:")) {
    try {
      const parsed = JSON.parse(trimmed.slice(5)) as MdotRef;
      if (parsed && Number.isFinite(Number(parsed.id))) {
        return { ...parsed, id: Number(parsed.id) };
      }
    } catch {
      return null;
    }
  }
  const mMatch = trimmed.match(/\/manga\/(\d+)/i);
  if (mMatch) return { k: "m", id: parseInt(mMatch[1], 10) };
  const cMatch = trimmed.match(/\/chapter\/(\d+)/i);
  if (cMatch) return { k: "c", id: parseInt(cMatch[1], 10) };
  if (/^\d+$/.test(trimmed)) return { k: "m", id: parseInt(trimmed, 10) };
  return null;
}

export function buildQuery(
  pairs: Array<[string, string | number | boolean | undefined | null]>,
): string {
  const out: string[] = [];
  for (const [k, v] of pairs) {
    if (v === undefined || v === null || v === "") continue;
    out.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}

export function appendQuery(path: string, qs: string): string {
  if (!qs) return path;
  return path.includes("?") ? `${path}&${qs}` : `${path}?${qs}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mdotGetJson<T>(
  pathWithQuery: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<T> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = /^https?:\/\//i.test(pathWithQuery)
    ? pathWithQuery
    : `${baseUrl}${pathWithQuery.startsWith("/") ? "" : "/"}${pathWithQuery}`;

  const headers = {
    "User-Agent": MANGADOT_UA,
    Accept: "application/json",
    Referer: `${baseUrl}/`,
  };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await providerContext.axios.get<T>(url, {
        headers,
        timeout: 20000,
        signal,
      });
      return res.data;
    } catch (err) {
      lastErr = err;
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      if (attempt === 0 && (status === 429 || (status && status >= 500))) {
        await sleep(800);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function toAbsoluteUrl(
  raw: string | null | undefined,
  baseUrl: string,
): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return `${baseUrl}${trimmed}`;
  return `${baseUrl}/${trimmed}`;
}

/**
 * Converts `/uploads/<name>.webp` to MangaDot's fast resized WebP thumbnail
 * (`/uploads/thumbs/320/<name>.webp.webp` or `640`).
 */
export function toThumbUrl(
  photo: string | null | undefined,
  baseUrl: string,
  size: "320" | "640" = "320",
): string {
  if (!photo) return "";
  const trimmed = photo.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/uploads/thumbs/")) {
    return `${baseUrl}${trimmed}`;
  }
  if (trimmed.startsWith("/uploads/")) {
    const rest = trimmed.slice("/uploads/".length);
    return `${baseUrl}/uploads/thumbs/${size}/${rest}.webp`;
  }
  return toAbsoluteUrl(trimmed, baseUrl);
}

export function formatOriginLabel(origin: string | null | undefined): string {
  const c = (origin || "").trim().toUpperCase();
  if (c === "KR") return "Manhwa";
  if (c === "CN" || c === "TW" || c === "HK") return "Manhua";
  if (c === "JP") return "Manga";
  return "Comic";
}

export function formatLanguageLabel(code: string | undefined | null): string {
  const c = (code || "").trim().toLowerCase();
  return LANGUAGE_LABELS[c] || (c ? c.toUpperCase() : "Unknown");
}

export function extractBaseMangaTitle(rawTitle: string): string {
  return (rawTitle || "")
    .replace(
      /\s*[\[(]\s*(?:official\s+)?(?:digital\s+)?(?:fan\s+)?(?:full[\s-]?)?colou?r(?:ed)?(?:\s+(?:comics?|edition|ver\.?|version))?\s*[\])]/gi,
      "",
    )
    .replace(
      /\s*[\[(]\s*(?:black\s*(?:&|and)\s*white|b\s*&\s*w|monochrome|bw|standard|original|official|webtoon|long\s*strip)\s*[\])]/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTitleKey(title: string): string {
  return (title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function detectMangaEdition(
  rawTitle: string,
  isLongstrip?: boolean,
): string {
  const t = rawTitle || "";
  if (/\bfan[\s-]?colou?r(?:ed)?\b/i.test(t)) return "Fan Colored";
  if (/\bofficial[\s-]?colou?r(?:ed)?\b|\bdigital\s+colou?r(?:ed)?\b/i.test(t)) {
    return "Official Colored";
  }
  if (/\bfull[\s-]?colou?r(?:ed)?\b|\bcolou?red\b|\bcolor\b/i.test(t)) {
    return "Colored";
  }
  if (isLongstrip) return "Webtoon";
  return "Black & White";
}

export function isSameOriginalWork(
  primaryTitle: string,
  candidateTitle: string,
): boolean {
  const keyA = normalizeTitleKey(extractBaseMangaTitle(primaryTitle));
  const keyB = normalizeTitleKey(extractBaseMangaTitle(candidateTitle));
  if (!keyA || keyA !== keyB) return false;

  const spinOffRe =
    /\b(?:gaiden|spin[\s-]?off|side\s*story|anthology|doujinshi|4[\s-]?koma|chibi|parody|omake|academy|party|in\s+love|light\s*novel|web\s*novel|story)\b/i;
  return spinOffRe.test(primaryTitle) === spinOffRe.test(candidateTitle);
}

export function parseNameList(raw: string | string[] | null | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || "").trim()).filter(Boolean);
  }
  const s = String(raw).trim();
  if (!s) return [];
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x || "").trim()).filter(Boolean);
      }
    } catch {
      // Fallback below
    }
  }
  return s
    .split(/[,;/]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function prioritizeLanguages(
  available: string[] | null | undefined,
  preferredLanguage: string,
  maxLangs = 12,
): string[] {
  const set = new Set<string>();
  for (const l of available || []) {
    const c = String(l || "").trim().toLowerCase();
    if (c) set.add(c);
  }
  if (set.size === 0) return [];
  const pref = (preferredLanguage || "").trim().toLowerCase();
  const list = Array.from(set).sort((a, b) => {
    if (pref && pref !== "all") {
      if (a === pref && b !== pref) return -1;
      if (b === pref && a !== pref) return 1;
    }
    const ia = LANGUAGE_PRIORITY.indexOf(a);
    const ib = LANGUAGE_PRIORITY.indexOf(b);
    if (ia >= 0 && ib >= 0 && ia !== ib) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
  return list.slice(0, maxLangs);
}

export function formatRatingScore(
  avgRating: number | string | null | undefined,
  rating: number | string | null | undefined,
): string | undefined {
  const avg = Number(avgRating);
  if (Number.isFinite(avg) && avg > 0) {
    return (avg > 10 ? avg / 10 : avg).toFixed(1);
  }
  const r = Number(rating);
  if (Number.isFinite(r) && r > 0) {
    return (r > 10 ? r / 10 : r).toFixed(1);
  }
  return undefined;
}

export function filterPageUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const url = (raw || "").replace(/[\r\n\t]+/g, "").trim();
    if (!/^https?:\/\//i.test(url)) continue;
    if (AD_IMAGE_RE.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

export async function getContentRatingParam(
  providerContext: ProviderContext,
): Promise<string> {
  const mode = await getSetting<string>(
    providerContext,
    "contentFilter",
    "safe_suggestive",
  );
  if (mode === "safe") return "safe";
  if (mode === "all") return "";
  return "safe,suggestive";
}
