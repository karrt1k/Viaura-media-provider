import { Post, ProviderContext } from "../types";

export const DEFAULT_BASE_URL = "https://new.bollyflix.ng";

export const FALLBACK_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export interface BollyQualityRef {
  quality: string;
  qualityLabel: string;
  size: string;
  audioHint?: string;
  links: string[];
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

export function cleanPostTitle(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/^Download\s+/i, "")
    .replace(/\s*[|~-]\s*BollyFlix.*$/i, "")
    .trim();
}

export function parseQualityAndSize(text: string): {
  quality: string;
  qualityLabel: string;
  size: string;
} {
  const clean = text.replace(/\s+/g, " ").trim();
  const resM = clean.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
  let quality = "1080";
  let qualityLabel = "1080p";
  if (resM) {
    const r = resM[1].toLowerCase();
    if (r === "4k" || r === "2160p") {
      quality = "2160";
      qualityLabel = "2160p 4K";
    } else {
      quality = r.replace("p", "");
      qualityLabel = `${quality}p`;
    }
  }
  if (/10bit/i.test(clean)) qualityLabel += " 10bit";
  else if (/hevc|x265/i.test(clean)) qualityLabel += " HEVC";

  const sizeM = clean.match(/(?:\[|\b)(\d+(?:\.\d+)?\s*(?:MB|GB)(?:\s*\/\s*E)?)(?:\]|\b)/i);
  const size = sizeM ? sizeM[1].replace(/\s+/g, "") : "";
  return { quality, qualityLabel, size };
}

export function extractAudioHint(text: string): string {
  const braced = text.match(/\{([^}]+)\}/);
  if (braced?.[1]) return braced[1].trim();
  const hits: string[] = [];
  for (const lang of ["Hindi", "English", "Tamil", "Telugu", "Malayalam", "Kannada", "Japanese", "Korean", "Punjabi"]) {
    if (new RegExp(`\\b${lang}\\b`, "i").test(text)) hits.push(lang);
  }
  return hits.slice(0, 3).join("-");
}

export function isBollyDownloadHost(href: string): boolean {
  return /(?:linksmod\.|fastdlserver\.|fxlinks\.|gdflix\.|hubcloud\.|driveseed\.|gofile\.io|filepress\.)/i.test(
    href,
  );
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

  $("article.latestPost, article.post").each((_, el) => {
    const card = $(el);
    const a = card.find("a.post-image, h2 a, h3 a, a[href]").first();
    const link = normalizeUrl(a.attr("href"), baseUrl);
    if (!link || seen.has(link)) return;
    if (/\/(?:category|tag|movies-by-|page|author)\//i.test(link)) return;

    const rawTitle =
      a.attr("title") ||
      card.find("h2.title, h3.title, .entry-title").first().text() ||
      card.find("img").first().attr("alt") ||
      "";
    const title = cleanPostTitle(rawTitle);
    if (!title) return;

    const img = card.find("img").first();
    const image = normalizeUrl(
      img.attr("data-src") || img.attr("data-lazy-src") || img.attr("src"),
      baseUrl,
    );

    const qMatch = rawTitle.match(/\b(2160p|4K|1080p|720p|480p)\b/i)?.[1];
    seen.add(link);
    posts.push({
      title,
      link,
      image,
      tag: qMatch || undefined,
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

export function encodeBundle(data: BollyQualityRef): string {
  return `bollyflix://bundle?d=${encodeURIComponent(JSON.stringify(data))}`;
}

export function decodeBundle(ref: string): BollyQualityRef | null {
  if (!ref.startsWith("bollyflix://bundle?d=")) return null;
  try {
    return JSON.parse(
      decodeURIComponent(ref.slice("bollyflix://bundle?d=".length)),
    ) as BollyQualityRef;
  } catch {
    return null;
  }
}
