import { ProviderContext } from "../types";

export const DEFAULT_API_BASE = "https://api.mangadex.org";
export const MANGADEX_SITE_ORIGIN = "https://mangadex.org";
export const MANGADEX_UPLOADS_ORIGIN = "https://uploads.mangadex.org";
export const MANGADEX_UA = "Viaura/1.0";
export const MANGA_IMAGE_ACCEPT =
  "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";

export type LangMap = Record<string, string | undefined>;

export interface MdRelationship {
  id: string;
  type: string;
  related?: string;
  attributes?: {
    fileName?: string;
    name?: string;
    [key: string]: unknown;
  };
}

export interface MdTag {
  id: string;
  type: string;
  attributes?: {
    name?: LangMap;
    group?: string;
  };
}

export interface MdMangaAttributes {
  title?: LangMap;
  altTitles?: LangMap[];
  description?: LangMap;
  links?: Record<string, string | undefined>;
  originalLanguage?: string;
  lastVolume?: string | null;
  lastChapter?: string | null;
  publicationDemographic?: string | null;
  status?: string | null;
  year?: number | null;
  contentRating?: string | null;
  tags?: MdTag[];
  availableTranslatedLanguages?: string[];
  latestUploadedChapter?: string | null;
}

export interface MdManga {
  id: string;
  type: string;
  attributes: MdMangaAttributes;
  relationships?: MdRelationship[];
}

export interface MdChapterAttributes {
  volume?: string | null;
  chapter?: string | null;
  title?: string | null;
  translatedLanguage?: string | null;
  externalUrl?: string | null;
  publishAt?: string | null;
  readableAt?: string | null;
  pages?: number;
}

export interface MdChapter {
  id: string;
  type: string;
  attributes: MdChapterAttributes;
  relationships?: MdRelationship[];
}

export interface MdCollectionResponse<T> {
  result?: string;
  response?: string;
  data?: T[];
  limit?: number;
  offset?: number;
  total?: number;
}

export interface MdEntityResponse<T> {
  result?: string;
  response?: string;
  data?: T;
}

export interface MdStatisticsResponse {
  result?: string;
  statistics?: Record<
    string,
    {
      rating?: {
        average?: number | null;
        bayesian?: number | null;
      };
      follows?: number;
    }
  >;
}

export interface MdAtHomeResponse {
  result?: string;
  baseUrl?: string;
  chapter?: {
    hash?: string;
    data?: string[];
    dataSaver?: string[];
  };
}

export interface MdMangaRef {
  k: "m";
  id: string;
  t?: string;
}

export interface MdChapterListRef {
  k: "l";
  id: string;
  lang: string;
  offset: number;
  limit: number;
  order: "asc" | "desc";
  t?: string;
  ed?: string;
}

export interface MdChapterRef {
  k: "c";
  id: string;
  t?: string;
  p?: number;
}

export type MdRef = MdMangaRef | MdChapterListRef | MdChapterRef;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function isUuid(val: string | undefined | null): val is string {
  return typeof val === "string" && UUID_RE.test(val.trim());
}

export function encodeRef(ref: MdRef): string {
  return `mdx:${JSON.stringify(ref)}`;
}

export function decodeRef(raw: string | undefined | null): MdRef | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("mdx:")) {
    try {
      const parsed = JSON.parse(trimmed.slice(4)) as MdRef;
      if (parsed && typeof parsed.id === "string" && isUuid(parsed.id)) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  const urlMatch = trimmed.match(
    /\/(?:title|chapter)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i,
  );
  if (urlMatch) {
    return {
      k: /\/chapter\//i.test(trimmed) ? "c" : "m",
      id: urlMatch[1],
    };
  }
  if (isUuid(trimmed)) {
    return { k: "m", id: trimmed };
  }
  return null;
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
  const override = await getSetting<string>(
    providerContext,
    "apiBaseOverride",
    "",
  );
  const cleaned = override.trim().replace(/\/+$/, "");
  if (cleaned && /^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  return DEFAULT_API_BASE;
}

export async function getContentRatings(
  providerContext: ProviderContext,
): Promise<string[]> {
  const filter = await getSetting<string>(
    providerContext,
    "contentFilter",
    "safe_suggestive",
  );
  if (filter === "safe") return ["safe"];
  if (filter === "all") return ["safe", "suggestive", "erotica"];
  return ["safe", "suggestive"];
}

export async function getPreferredLanguage(
  providerContext: ProviderContext,
): Promise<string> {
  const lang = await getSetting<string>(
    providerContext,
    "preferredLanguage",
    "en",
  );
  return lang || "en";
}

export function buildQuery(
  pairs: Array<[string, string | number | undefined | null]>,
): string {
  const parts: string[] = [];
  for (const [k, v] of pairs) {
    if (v === undefined || v === null || v === "") continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join("&");
}

export function appendQuery(basePath: string, extraQuery: string): string {
  if (!extraQuery) return basePath;
  return basePath.includes("?")
    ? `${basePath}&${extraQuery}`
    : `${basePath}?${extraQuery}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mdGetJson<T>(
  pathWithQuery: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<T> {
  const apiBase = await getApiBase(providerContext);
  const url = /^https?:\/\//i.test(pathWithQuery)
    ? pathWithQuery
    : `${apiBase}${pathWithQuery.startsWith("/") ? "" : "/"}${pathWithQuery}`;

  const reqHeaders = {
    "User-Agent": MANGADEX_UA,
    Accept: "application/json",
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await providerContext.axios.get<T>(url, {
        headers: reqHeaders,
        timeout: 15000,
        signal,
      });
      return res.data;
    } catch (err) {
      lastError = err;
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      if (attempt === 0 && (status === 429 || (status && status >= 500))) {
        await sleep(900);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export function pickLocalizedText(
  map: LangMap | undefined,
  preferred: string[] = ["en", "ja-ro", "ko-ro", "zh-ro"],
): string {
  if (!map || typeof map !== "object") return "";
  for (const key of preferred) {
    const val = map[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  const keys = Object.keys(map);
  for (const key of keys) {
    const val = map[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

export function pickMangaTitle(attrs: MdMangaAttributes | undefined): string {
  if (!attrs) return "Untitled";
  if (attrs.title?.en && attrs.title.en.trim()) return attrs.title.en.trim();
  if (Array.isArray(attrs.altTitles)) {
    for (const alt of attrs.altTitles) {
      if (alt?.en && alt.en.trim()) return alt.en.trim();
    }
  }
  return (
    pickLocalizedText(attrs.title, ["ja-ro", "ko-ro", "zh-ro", "en"]) ||
    "Untitled"
  );
}

export function extractBaseMangaTitle(rawTitle: string): string {
  return (rawTitle || "")
    .replace(
      /\s*[\[(]\s*(?:official\s+)?(?:digital\s+)?(?:full[\s-]?)?colou?red(?:\s+(?:comics?|edition|ver\.?|version))?\s*[\])]/gi,
      "",
    )
    .replace(
      /\s*[\[(]\s*(?:black\s*(?:&|and)\s*white|b\s*&\s*w|monochrome|bw|standard|original|official)\s*[\])]/gi,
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
  tags?: MdTag[],
  relatedHint?: string,
): string {
  const tagNames = (tags || [])
    .map((t) => pickLocalizedText(t.attributes?.name, ["en"]))
    .join(" ");
  const haystack = `${rawTitle} ${tagNames}`;
  if (/\bfan[\s-]?colou?red\b/i.test(haystack)) return "Fan Colored";
  if (/\bofficial[\s-]?colou?red\b|\bdigital\s+colou?red\b/i.test(haystack)) {
    return "Official Colored";
  }
  if (
    relatedHint === "colored" ||
    /\bfull[\s-]?colou?r(?:ed)?\b|\bcolou?red\b/i.test(haystack)
  ) {
    return "Colored";
  }
  if (/\bwebtoon\b|\blong\s*strip\b/i.test(haystack)) return "Webtoon";
  return "Black & White";
}

export function sortLanguageCodes(
  entries: Array<{ code: string; count: number }>,
  preferredLanguage = "en",
): Array<{ code: string; count: number }> {
  const pref = (preferredLanguage || "").trim().toLowerCase();
  return [...entries].sort((a, b) => {
    const ca = a.code.toLowerCase();
    const cb = b.code.toLowerCase();
    if (pref && pref !== "all") {
      if (ca === pref && cb !== pref) return -1;
      if (cb === pref && ca !== pref) return 1;
    }
    const ia = LANGUAGE_PRIORITY.indexOf(ca);
    const ib = LANGUAGE_PRIORITY.indexOf(cb);
    if (ia >= 0 && ib >= 0 && ia !== ib) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return b.count - a.count;
  });
}

export function prioritizeCandidateLanguages(
  available: string[] | undefined,
  preferredLanguage: string,
  maxCount = 8,
): string[] {
  const unique = new Set<string>();
  for (const raw of available || []) {
    const c = (raw || "").trim().toLowerCase();
    if (c) unique.add(c);
  }
  const ordered = sortLanguageCodes(
    Array.from(unique).map((code) => ({ code, count: 0 })),
    preferredLanguage,
  ).map((x) => x.code);
  return ordered.slice(0, maxCount);
}

/**
 * Fetches exact readable (non-external, non-empty) chapter count for one language using limit=0 (~150 bytes).
 */
export async function getReadableChapterCount(
  mangaId: string,
  lang: string,
  providerContext: ProviderContext,
): Promise<number> {
  const pairs: Array<[string, string | number]> = [
    ["limit", 0],
    ["includeExternalUrl", 0],
    ["includeEmptyPages", 0],
  ];
  if (lang !== "all") {
    pairs.push(["translatedLanguage[]", lang]);
  }
  const res = await mdGetJson<MdCollectionResponse<MdChapter>>(
    `/manga/${mangaId}/feed?${buildQuery(pairs)}`,
    providerContext,
  );
  return Number(res?.total || 0);
}

export async function collectReadableLanguageCounts(
  manga: MdManga,
  preferredLanguage: string,
  providerContext: ProviderContext,
  maxLangs = 8,
): Promise<Array<{ code: string; count: number }>> {
  const candidates = prioritizeCandidateLanguages(
    manga.attributes?.availableTranslatedLanguages,
    preferredLanguage,
    maxLangs,
  );
  if (candidates.length === 0) return [];

  const found: Array<{ code: string; count: number }> = [];
  const batchSize = 4;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (code) => ({
        code,
        count: await getReadableChapterCount(manga.id, code, providerContext),
      })),
    );
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value.count > 0) {
        found.push(r.value);
      }
    }
  }

  if (found.length === 0) {
    try {
      const totalAll = await getReadableChapterCount(
        manga.id,
        "all",
        providerContext,
      );
      if (totalAll > 0) {
        found.push({ code: "all", count: totalAll });
      }
    } catch {
      // Leave empty cleanly
    }
  }

  return sortLanguageCodes(found, preferredLanguage);
}

export function cleanDescription(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^---\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function getCoverUrl(
  manga: MdManga,
  size: "256" | "512" | "original" = "512",
): string {
  const rel = manga.relationships?.find((r) => r.type === "cover_art");
  const fileName = rel?.attributes?.fileName;
  if (!fileName || typeof fileName !== "string") return "";
  const base = `${MANGADEX_UPLOADS_ORIGIN}/covers/${manga.id}/${fileName}`;
  if (size === "original") return base;
  return `${base}.${size}.jpg`;
}

export function formatTypeLabel(origLang: string | undefined): string {
  const code = (origLang || "").toLowerCase();
  if (code === "ko") return "Manhwa";
  if (code === "zh" || code === "zh-hk") return "Manhua";
  if (code === "ja") return "Manga";
  return "Comic";
}

export function formatStatusLabel(status: string | null | undefined): string {
  switch ((status || "").toLowerCase()) {
    case "ongoing":
      return "Ongoing";
    case "completed":
      return "Completed";
    case "hiatus":
      return "Hiatus";
    case "cancelled":
      return "Cancelled";
    default:
      return "";
  }
}

export function formatLanguageLabel(code: string | undefined | null): string {
  const c = (code || "").toLowerCase();
  return LANGUAGE_LABELS[c] || (c ? c.toUpperCase() : "Unknown");
}
