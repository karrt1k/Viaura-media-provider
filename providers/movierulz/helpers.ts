import { Post, ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://www.5movierulz.equipment";

export const FALLBACK_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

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
  const m = url.match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

export function cleanHref(href: string | undefined | null): string {
  if (!href) return "";
  return href.replace(/[\r\n\t]+/g, "").trim();
}

export function normalizeUrl(
  href: string | undefined | null,
  baseUrl: string,
): string {
  const t = cleanHref(href);
  if (!t || t.startsWith("#") || t.startsWith("javascript:") || t.startsWith("data:")) {
    return "";
  }
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("//")) return `https:${t}`;
  const origin = extractOrigin(baseUrl) || DEFAULT_BASE_URL;
  if (t.startsWith("/")) return `${origin}${t}`;
  return `${origin}/${t}`;
}

export function buildPaginatedUrl(
  baseUrl: string,
  filter: string,
  page: number,
): string {
  const p = Math.max(1, page || 1);
  if (!filter || filter === "/") {
    return p === 1 ? `${baseUrl}/` : `${baseUrl}/page/${p}`;
  }
  const full = normalizeUrl(filter, baseUrl).replace(/\/+$/, "");
  return p === 1 ? full : `${full}/page/${p}`;
}

export function cleanTitle(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\s*[-–|]\s*5?MovieRulz.*$/i, "")
    .replace(/\s*Full\s+Movie\s+Watch\s+Online.*$/i, "")
    .trim();
}

export function parseFilmCards(
  html: string,
  baseUrl: string,
  providerContext: ProviderContext,
): Post[] {
  const { cheerio } = providerContext;
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  $(".boxed.film").each((_, el) => {
    const card = $(el);
    const a = card.find("a[href]").first();
    const link = normalizeUrl(a.attr("href"), baseUrl);
    if (!link || seen.has(link)) return;
    if (/\/(?:category|language|year|actor|director)\//i.test(link)) return;

    const rawTitle =
      a.attr("title") ||
      card.find("b").first().text() ||
      card.find("p").first().text() ||
      card.find("img").first().attr("alt") ||
      "";
    const title = cleanTitle(rawTitle);
    if (!title) return;

    const img = card.find("img").first();
    const image = normalizeUrl(
      img.attr("data-src") || img.attr("src"),
      baseUrl,
    );

    const langMatch = rawTitle.match(/\[([^\]]+)\]/);
    seen.add(link);
    posts.push({
      title,
      link,
      image,
      tag: langMatch?.[1] || undefined,
    });
  });

  return posts;
}

export async function fetchHtml(
  url: string,
  providerContext: ProviderContext,
  referer?: string,
  signal?: AbortSignal,
): Promise<string> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const res = await axios.get<string>(url, {
    headers: {
      "User-Agent": commonHeaders["User-Agent"] || FALLBACK_UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      Referer: referer || `${baseUrl}/`,
    },
    timeout: 15000,
    signal,
    responseType: "text",
  });
  return String(res.data || "");
}
