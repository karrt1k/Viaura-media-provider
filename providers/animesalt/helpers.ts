import { Post, ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://animesalt.pw";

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

export function normalizeUrl(
  href: string | undefined | null,
  baseUrl: string,
): string {
  if (!href) return "";
  const t = href.trim();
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

export function cleanTitle(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\s*[–—|-]\s*Anime\s*Salt.*$/i, "")
    .replace(/^Image\s+/i, "")
    .trim();
}

export function parseArticlePosts(
  html: string,
  baseUrl: string,
  providerContext: ProviderContext,
): Post[] {
  const { cheerio } = providerContext;
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  $("article.post").each((_, el) => {
    const card = $(el);
    const rawHtml = card.html() || "";
    if (rawHtml.includes("${item.")) return;

    const a = card.find("a.lnk-blk").first().length
      ? card.find("a.lnk-blk").first()
      : card.find("a[href]").first();
    const link = normalizeUrl(a.attr("href"), baseUrl);
    if (!link || seen.has(link)) return;
    if (!/\/(?:series|movies|episode)\//i.test(link)) return;

    const rawTitle =
      card.find(".entry-title").first().text().trim() ||
      a.attr("title") ||
      card.find("img").first().attr("alt") ||
      "";
    const title = cleanTitle(rawTitle);
    if (!title) return;

    const img = card.find("img").first();
    const rawImg =
      img.attr("data-src") ||
      img.attr("data-lazy-src") ||
      img.attr("data-original") ||
      img.attr("src") ||
      "";
    const image = normalizeUrl(rawImg, baseUrl);

    const badge = card
      .find(".post-ql, .year, .vote")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim();

    seen.add(link);
    posts.push({
      title,
      link,
      image,
      tag: badge || undefined,
    });
  });

  return posts;
}

export async function fetchHtml(
  url: string,
  providerContext: ProviderContext,
  referer?: string,
  isAjax?: boolean,
  signal?: AbortSignal,
): Promise<string> {
  const { axios, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const headers: Record<string, string> = {
    "User-Agent": commonHeaders["User-Agent"] || FALLBACK_UA,
    Accept: isAjax
      ? "text/html,application/json,*/*"
      : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    Referer: referer || `${baseUrl}/`,
  };
  if (isAjax) {
    headers["X-Requested-With"] = "XMLHttpRequest";
  }
  const res = await axios.get<string>(url, {
    headers,
    timeout: 15000,
    signal,
    responseType: "text",
  });
  return String(res.data || "");
}

export function encodeSeasonRef(data: {
  baseUrl: string;
  postId: string;
  season: string;
  seriesUrl: string;
}): string {
  return `animesalt://season?base=${encodeURIComponent(data.baseUrl)}&post=${encodeURIComponent(data.postId)}&season=${encodeURIComponent(data.season)}&url=${encodeURIComponent(data.seriesUrl)}`;
}

export function decodeSeasonRef(ref: string): {
  baseUrl: string;
  postId: string;
  season: string;
  seriesUrl: string;
} | null {
  if (!ref.startsWith("animesalt://season?")) return null;
  const qs = ref.slice("animesalt://season?".length);
  const out: Record<string, string> = {};
  for (const part of qs.split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    out[part.slice(0, eq)] = decodeURIComponent(part.slice(eq + 1));
  }
  if (!out.post || !out.season) return null;
  return {
    baseUrl: out.base || DEFAULT_BASE_URL,
    postId: out.post,
    season: out.season,
    seriesUrl: out.url || DEFAULT_BASE_URL,
  };
}
