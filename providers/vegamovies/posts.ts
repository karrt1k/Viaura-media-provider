import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  cleanPostTitle,
  getBaseUrl,
  normalizeUrl,
  vegaFetchHtml,
} from "./helpers";

export function parseVegaPostsHtml(
  cheerio: ProviderContext["cheerio"],
  html: string,
  baseUrl: string,
): Post[] {
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  $("article.post-item, article.post, .blog-items article").each((_, el) => {
    const node = $(el);
    const a = node.find("h3.entry-title a[href], a.blog-img[href], a[href]").first();
    const rawHref = a.attr("href") || "";
    const link = normalizeUrl(rawHref, baseUrl);
    if (
      !link ||
      seen.has(link) ||
      /\/(category|tag|movies-by-|page\/)/i.test(link)
    ) {
      return;
    }

    const imgEl = node.find("img").first();
    const image = normalizeUrl(
      imgEl.attr("data-src") || imgEl.attr("data-lazy-src") || imgEl.attr("src"),
      baseUrl,
    );

    const rawTitle =
      node.find("h3.entry-title a").text() ||
      a.attr("title") ||
      imgEl.attr("alt") ||
      "";
    const title = cleanPostTitle(rawTitle);
    if (!title) return;

    seen.add(link);
    posts.push({ title, link, image });
  });

  return posts;
}

interface WpRestPost {
  link?: string;
  title?: { rendered?: string };
  meta?: { fifu_image_url?: string };
  _embedded?: {
    "wp:featuredmedia"?: { source_url?: string }[];
  };
}

export async function searchVegaMovies(
  query: string,
  page: number,
  baseUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Post[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const p = Math.max(1, page || 1);
  const q = query.trim();
  if (!q) return [];

  // Primary: WP REST JSON endpoint bypasses Cloudflare HTML challenge cleanly
  try {
    const apiUrl = `${baseUrl}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=20&page=${p}&_embed=wp:featuredmedia`;
    const res = await axios.get<WpRestPost[]>(apiUrl, {
      headers: {
        "User-Agent":
          commonHeaders["User-Agent"] ||
          "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
        Accept: "application/json",
        Referer: `${baseUrl}/`,
      },
      timeout: 12000,
      signal,
    });
    const list =
      typeof res.data === "string" ? (JSON.parse(res.data) as WpRestPost[]) : res.data;
    if (Array.isArray(list) && list.length > 0) {
      const out: Post[] = [];
      const seen = new Set<string>();
      for (const item of list) {
        const link = normalizeUrl(item.link || "", baseUrl);
        const title = cleanPostTitle(item.title?.rendered || "");
        const image = normalizeUrl(
          item.meta?.fifu_image_url ||
            item._embedded?.["wp:featuredmedia"]?.[0]?.source_url ||
            "",
          baseUrl,
        );
        if (!link || !title || seen.has(link)) continue;
        seen.add(link);
        out.push({ title, link, image });
      }
      if (out.length > 0) return out;
    }
  } catch {
    // Fall back to standard HTML search
  }

  const htmlUrl =
    p === 1
      ? `${baseUrl}/?s=${encodeURIComponent(q)}`
      : `${baseUrl}/page/${p}/?s=${encodeURIComponent(q)}`;
  const html = await vegaFetchHtml(htmlUrl, providerContext, signal, `${baseUrl}/`, true);
  if (!html) return [];
  return parseVegaPostsHtml(cheerio, html, baseUrl);
}

export const getPosts = async function ({
  filter,
  page,
  providerValue,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const { cheerio } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const targetUrl = buildPaginatedUrl(baseUrl, filter, page);
  const html = await vegaFetchHtml(targetUrl, providerContext, signal, `${baseUrl}/`, true);
  if (!html) return [];
  return parseVegaPostsHtml(cheerio, html, baseUrl);
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  providerValue,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const baseUrl = await getBaseUrl(providerContext);
  return searchVegaMovies(searchQuery, page, baseUrl, providerContext, signal);
};
