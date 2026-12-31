import { ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://mangaraw4u.com";
export const MANGARAW4U_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
export const MANGA_IMAGE_ACCEPT =
  "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";

export interface Mr4uRef {
  k: "m" | "l" | "c";
  slug: string;
  ch?: string;
  offset?: number;
  limit?: number;
  order?: "asc" | "desc";
  t?: string;
}

const AD_IMAGE_RE =
  /(?:doubleclick|googlesyndication|adserver|analytics|pixel|spacer|blank\.gif|loading\.gif|1x1|favicon|stylish-airport|dcncc\.jpg|discord-banner|telegram-banner)/i;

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

export function encodeRef(ref: Mr4uRef): string {
  return `mr4u:${JSON.stringify(ref)}`;
}

export function decodeRef(raw: string | undefined | null): Mr4uRef | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("mr4u:")) {
    try {
      const parsed = JSON.parse(trimmed.slice(5)) as Mr4uRef;
      if (parsed && parsed.slug) return parsed;
    } catch {
      return null;
    }
  }
  const chMatch = trimmed.match(/\/manga\/([^/?#]+)\/([^/?#]+)/i);
  if (chMatch) return { k: "c", slug: chMatch[1], ch: chMatch[2] };
  const mMatch = trimmed.match(/\/manga\/([^/?#]+)/i);
  if (mMatch) return { k: "m", slug: mMatch[1] };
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

export function normalizeUrl(raw: string | undefined, baseUrl: string): string {
  const cleaned = (raw || "").replace(/[\r\n\t]+/g, "").trim();
  if (!cleaned || cleaned.startsWith("data:") || cleaned.startsWith("javascript:")) {
    return "";
  }
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith("//")) return `https:${cleaned}`;
  if (cleaned.startsWith("/")) return `${baseUrl}${cleaned}`;
  return `${baseUrl}/${cleaned}`;
}

export function pickImageUrl(
  attrs: Record<string, string | undefined>,
  baseUrl: string,
): string {
  const candidates = [
    attrs["data-src"],
    attrs["data-lazy-src"],
    attrs["data-original"],
    attrs["data-full-url"],
    attrs["data-cfsrc"],
    attrs.src,
  ];
  for (const raw of candidates) {
    const u = normalizeUrl(raw, baseUrl);
    if (u) return u;
  }
  return "";
}

export function filterPageUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const u = (raw || "").replace(/[\r\n\t]+/g, "").trim();
    if (!/^https?:\/\//i.test(u)) continue;
    if (AD_IMAGE_RE.test(u)) continue;
    if (/\/cover\/\d+(?:-thumb)?\.jpg/i.test(u)) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

export function extractSlugFromUrl(href: string | undefined): string {
  if (!href) return "";
  const m = href.match(/\/manga\/([^/?#]+)/i);
  return m ? m[1].trim() : "";
}

export function hasJapaneseChars(text: string): boolean {
  return JAPANESE_CHAR_RE.test(text || "");
}

export function normalizeTitleKey(title: string): string {
  return (title || "")
    .toLowerCase()
    .replace(/[\s\-_—–・:：!！?？.,。、()（）\[\]【】「」『』〜~]+/g, " ")
    .trim();
}

export function extractBaseRawTitle(rawTitle: string): string {
  return (rawTitle || "")
    .replace(
      /\s*[\[(（【]\s*(?:カラー版?|フルカラー|official\s*colored|digital\s*colored|colored|raw|モノクロ版?|b\s*&\s*w)\s*[\])）】]/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function detectRawEdition(rawTitle: string): string {
  if (/フルカラー|カラー版?|colou?red|color/i.test(rawTitle || "")) {
    return "Colored";
  }
  return "Black & White";
}

export function formatRawStatus(text: string): string | undefined {
  const t = (text || "").trim();
  if (/連載中|ongoing/i.test(t)) return "Ongoing";
  if (/完結|completed|finished/i.test(t)) return "Completed";
  if (/休載|hiatus/i.test(t)) return "Hiatus";
  return undefined;
}

export function formatChapterNumber(raw: string | undefined): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return (raw || "").trim();
  return Number.isInteger(n) ? String(n) : String(n).replace(/\.?0+$/, "");
}

export async function mr4uGetHtml(
  pathOrUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = /^https?:\/\//i.test(pathOrUrl)
    ? pathOrUrl
    : `${baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
  const res = await providerContext.axios.get<string>(url, {
    headers: {
      "User-Agent": MANGARAW4U_UA,
      Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      "Accept-Language": "ja,en-US;q=0.8,en;q=0.7",
      Referer: `${baseUrl}/`,
    },
    timeout: 25000,
    signal,
  });
  return typeof res.data === "string" ? res.data : String(res.data || "");
}

export async function mr4uGetJson<T>(
  pathOrUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<T> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = /^https?:\/\//i.test(pathOrUrl)
    ? pathOrUrl
    : `${baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
  const res = await providerContext.axios.get<T>(url, {
    headers: {
      "User-Agent": MANGARAW4U_UA,
      Accept: "application/json",
      Referer: `${baseUrl}/`,
    },
    timeout: 15000,
    signal,
  });
  return res.data;
}

/**
 * Resolves an English or Romaji query (e.g. "Demon Slayer", "Solo Leveling")
 * into original Japanese + Romaji titles so mangaraw4u.com returns exact raw manga.
 * Uses MangaDex first (handles KR manhwa -> JP title synonyms cleanly), then AniList fallback.
 */
export async function resolveJapaneseSearchTerms(
  query: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string[]> {
  const clean = (query || "").trim();
  if (clean.length < 2 || hasJapaneseChars(clean)) return [];

  const terms: string[] = [];
  const seen = new Set<string>([clean.toLowerCase()]);
  const add = (candidate: string | undefined | null) => {
    const c = (candidate || "").trim();
    if (!c || c.length < 2) return;
    const k = c.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    terms.push(c);
  };

  // 1) MangaDex (ordered by followedCount so popular main title wins over spin-offs)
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
      if (attrs.title?.ja) add(attrs.title.ja);
      for (const alt of attrs.altTitles || []) {
        if (alt.ja) add(alt.ja);
      }
      if (attrs.title?.["ja-ro"]) add(attrs.title["ja-ro"]);
      for (const alt of attrs.altTitles || []) {
        if (alt["ja-ro"]) add(alt["ja-ro"]);
      }
      if (terms.length >= 3) break;
    }
  } catch {
    // Silent fallback to AniList
  }

  // 2) AniList GraphQL fallback (sorted by popularity)
  if (terms.length === 0) {
    try {
      const res = await providerContext.axios.post<{
        data?: {
          Page?: {
            media?: Array<{
              title?: { romaji?: string; english?: string; native?: string };
              synonyms?: string[];
            }>;
          };
        };
      }>(
        "https://graphql.anilist.co",
        {
          query:
            "query ($s: String) { Page(perPage: 2) { media(search: $s, type: MANGA, sort: [POPULARITY_DESC]) { title { romaji english native } synonyms } } }",
          variables: { s: clean },
        },
        {
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          timeout: 4500,
          signal,
        },
      );
      for (const m of res.data?.data?.Page?.media || []) {
        if (m.title?.native && hasJapaneseChars(m.title.native)) {
          add(m.title.native);
        }
        for (const syn of m.synonyms || []) {
          if (hasJapaneseChars(syn)) add(syn);
        }
        if (m.title?.romaji) add(m.title.romaji);
        if (terms.length >= 3) break;
      }
    } catch {
      // Proceed cleanly with original query
    }
  }

  // Prefer Japanese native titles first, cap at 3 alternate lookups
  const jaFirst = terms.filter((t) => hasJapaneseChars(t));
  const other = terms.filter((t) => !hasJapaneseChars(t));
  return [...jaFirst, ...other].slice(0, 3);
}
