import { ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://raw.senmanga.com";
export const SENMANGA_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
export const MANGA_IMAGE_ACCEPT =
  "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";

export interface SmGenre {
  id?: string;
  name?: string;
  slug?: string;
}

export interface SmChapterItem {
  id?: number | string;
  title?: string | null;
  slug?: number | string;
  url?: number | string;
  number?: number | string | null;
  chapter?: number | string | null;
  created_at?: string | null;
  publishedAt?: string | null;
  last_update?: string | null;
}

export interface SmSeriesItem {
  id?: number | string;
  slug?: string;
  url?: string;
  title?: string;
  alt_name?: string | null;
  coverUrl?: string | null;
  cover?: string | null;
  backdropUrl?: string | null;
  status?: string | null;
  type?: string | null;
  rating?: string | number | null;
  views?: number | null;
  releasedYear?: number | string | null;
  released?: number | string | null;
  synopsis?: string | null;
  summary?: string | null;
  authors?: Array<string | { name?: string }> | null;
  artists?: Array<string | { name?: string }> | null;
  artist?: Array<string | { name?: string }> | null;
  genres?: Array<string | SmGenre> | null;
  genre?: string | null;
  latestChapters?: SmChapterItem[] | null;
  chapterList?: SmChapterItem[] | null;
}

export interface SmRef {
  k: "m" | "l" | "c";
  slug: string;
  ch?: string;
  offset?: number;
  limit?: number;
  order?: "asc" | "desc";
  t?: string;
}

const AD_IMAGE_RE =
  /(?:doubleclick|googlesyndication|adserver|analytics|pixel|spacer|blank\.gif|loading\.gif|1x1|favicon|leapedunarmed|driverhugoverblown)/i;

const JAPANESE_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/;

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

export function encodeRef(ref: SmRef): string {
  return `rsm:${JSON.stringify(ref)}`;
}

export function decodeRef(raw: string | undefined | null): SmRef | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("rsm:")) {
    try {
      const parsed = JSON.parse(trimmed.slice(4)) as SmRef;
      if (parsed && parsed.slug) return parsed;
    } catch {
      return null;
    }
  }
  const cleanPath = trimmed
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+|\/+$/g, "");
  const parts = cleanPath.split("/").filter(Boolean);
  if (parts.length >= 2) return { k: "c", slug: parts[0], ch: parts[1] };
  if (parts.length === 1) return { k: "m", slug: parts[0] };
  return null;
}

export function buildQuery(
  pairs: Array<[string, string | number | undefined | null]>,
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

export async function smGetJson<T>(
  pathWithQuery: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<T> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = /^https?:\/\//i.test(pathWithQuery)
    ? pathWithQuery
    : `${baseUrl}${pathWithQuery.startsWith("/") ? "" : "/"}${pathWithQuery}`;

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await providerContext.axios.get<T>(url, {
        headers: {
          "User-Agent": SENMANGA_UA,
          Accept: "application/json",
          Referer: `${baseUrl}/`,
        },
        timeout: 18000,
        signal,
      });
      return res.data;
    } catch (err) {
      lastErr = err;
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      if (attempt === 0 && (status === 429 || (status && status >= 500))) {
        await sleep(700);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function normalizeUrl(raw: string | null | undefined, baseUrl: string): string {
  const cleaned = (raw || "").replace(/[\r\n\t]+/g, "").trim();
  if (!cleaned || cleaned.startsWith("data:")) return "";
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith("//")) return `https:${cleaned}`;
  if (cleaned.startsWith("/")) return `${baseUrl}${cleaned}`;
  return `${baseUrl}/${cleaned}`;
}

export function filterPageUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const u = (raw || "").replace(/[\r\n\t]+/g, "").trim();
    if (!/^https?:\/\//i.test(u)) continue;
    if (AD_IMAGE_RE.test(u)) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

export function cleanSynopsis(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function formatStatusLabel(status: string | null | undefined): string | undefined {
  switch ((status || "").trim().toLowerCase()) {
    case "ongoing":
    case "publishing":
      return "Ongoing";
    case "completed":
    case "finished":
      return "Completed";
    case "hiatus":
      return "Hiatus";
    case "cancelled":
    case "dropped":
      return "Cancelled";
    default:
      return status ? status.charAt(0).toUpperCase() + status.slice(1) : undefined;
  }
}

export function formatTypeLabel(type: string | null | undefined): string {
  const t = (type || "").trim().toLowerCase();
  if (t === "manhwa") return "Manhwa";
  if (t === "manhua") return "Manhua";
  return "Manga";
}

export function extractNames(
  arr: Array<string | { name?: string }> | null | undefined,
): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const name =
      typeof item === "string"
        ? item.trim()
        : typeof item?.name === "string"
          ? item.name.trim()
          : "";
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      out.push(name);
    }
  }
  return out;
}

export function extractBaseTitle(rawTitle: string): string {
  return (rawTitle || "")
    .replace(
      /\s*[\[(]\s*(?:official\s+)?(?:digital\s+)?(?:full[\s-]?)?colou?r(?:ed)?(?:\s+(?:comics?|edition|ver\.?))?\s*[\])]/gi,
      "",
    )
    .replace(/\s*[\[(]\s*(?:raw|black\s*(?:&|and)\s*white|b\s*&\s*w|monochrome)\s*[\])]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTitleKey(title: string): string {
  return (title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, " ")
    .trim();
}

export function detectEdition(rawTitle: string): string {
  if (/colou?r(?:ed)?|フルカラー|カラー/i.test(rawTitle || "")) return "Colored";
  return "Black & White";
}

export function hasJapaneseChars(text: string): boolean {
  return JAPANESE_CHAR_RE.test(text || "");
}

/**
 * Fallback English/Romaji -> Japanese/Romaji title lookup when raw.senmanga.com's
 * built-in search returns 0 hits (e.g. niche titles or manhwa known under JP names).
 */
export async function resolveAlternateSearchTerms(
  query: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string[]> {
  const clean = (query || "").trim();
  if (clean.length < 2) return [];
  const terms: string[] = [];
  const seen = new Set<string>([clean.toLowerCase()]);
  const add = (val: string | undefined | null) => {
    const c = (val || "").trim();
    if (!c || c.length < 2 || seen.has(c.toLowerCase())) return;
    seen.add(c.toLowerCase());
    terms.push(c);
  };

  try {
    const qs = buildQuery([
      ["title", clean],
      ["limit", 3],
      ["order[followedCount]", "desc"],
    ]);
    const res = await providerContext.axios.get<{
      data?: Array<{
        attributes?: {
          title?: Record<string, string | undefined>;
          altTitles?: Array<Record<string, string | undefined>>;
        };
      }>;
    }>(`https://api.mangadex.org/manga?${qs}`, {
      headers: { "User-Agent": "Viaura/1.0", Accept: "application/json" },
      timeout: 4500,
      signal,
    });
    for (const item of res.data?.data || []) {
      const attrs = item.attributes;
      if (!attrs) continue;
      if (attrs.title?.["ja-ro"]) add(attrs.title["ja-ro"]);
      for (const alt of attrs.altTitles || []) {
        if (alt["ja-ro"]) add(alt["ja-ro"]);
        if (alt.ja) add(alt.ja);
      }
      if (attrs.title?.en) add(attrs.title.en);
      if (terms.length >= 3) break;
    }
  } catch {
    // Silent fallback
  }

  return terms.slice(0, 2);
}
