import { ProviderContext } from "../types";

export const DEFAULT_API_BASE = "https://api.mangadex.org";
export const MANGADEX_SITE_ORIGIN = "https://mangadex.org";
export const MANGADEX_UPLOADS_ORIGIN = "https://uploads.mangadex.org";
export const MANGADEX_UA = "Viaura/1.0";

export type LangMap = Record<string, string | undefined>;

export interface MdRelationship {
  id: string;
  type: string;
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
        await sleep(800);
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
  switch (c) {
    case "en":
      return "English";
    case "hi":
      return "Hindi";
    case "ja":
      return "Japanese";
    case "ko":
      return "Korean";
    case "zh":
    case "zh-hk":
      return "Chinese";
    case "es":
    case "es-la":
      return "Spanish";
    case "pt-br":
    case "pt":
      return "Portuguese";
    case "fr":
      return "French";
    case "id":
      return "Indonesian";
    case "all":
      return "All Languages";
    default:
      return c ? c.toUpperCase() : "Unknown";
  }
}
