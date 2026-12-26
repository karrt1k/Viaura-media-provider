import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  cleanPostTitle,
  getBaseUrl,
  modFetchHtml,
  normalizeUrl,
} from "./helpers";

export function parseMoviesModPosts(
  cheerio: ProviderContext["cheerio"],
  html: string,
  baseUrl: string,
): Post[] {
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  $("article.latestPost, article.post, .blog-items article").each((_, el) => {
    const node = $(el);
    const a =
      node.find("h2.title a[href]").first().length
        ? node.find("h2.title a[href]").first()
        : node.find("a.post-image[href], a[href]").first();
    const rawHref = a.attr("href") || "";
    const link = normalizeUrl(rawHref, baseUrl);
    if (
      !link ||
      seen.has(link) ||
      /\/(category|tag|quality|size|language|year|ott|page)\//i.test(link)
    ) {
      return;
    }

    const imgEl = node.find("img").first();
    const image = normalizeUrl(
      imgEl.attr("data-src") || imgEl.attr("data-lazy-src") || imgEl.attr("src"),
      baseUrl,
    );

    const rawTitle =
      node.find("h2.title").text() ||
      a.attr("title") ||
      node.find("a.post-image").attr("title") ||
      imgEl.attr("alt") ||
      "";
    const title = cleanPostTitle(rawTitle);
    if (!title) return;

    seen.add(link);
    posts.push({ title, link, image });
  });

  return posts;
}

export async function searchMoviesMod(
  query: string,
  page: number,
  baseUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Post[]> {
  const p = Math.max(1, page || 1);
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const searchUrl =
    p === 1
      ? `${baseUrl}/search/${encodeURIComponent(cleanQ)}`
      : `${baseUrl}/search/${encodeURIComponent(cleanQ)}/page/${p}/`;

  let html = await modFetchHtml(searchUrl, providerContext, signal, `${baseUrl}/`);
  if (!html) {
    const fbUrl =
      p === 1
        ? `${baseUrl}/?s=${encodeURIComponent(cleanQ)}`
        : `${baseUrl}/page/${p}/?s=${encodeURIComponent(cleanQ)}`;
    html = await modFetchHtml(fbUrl, providerContext, signal, `${baseUrl}/`);
  }
  if (!html) return [];
  return parseMoviesModPosts(providerContext.cheerio, html, baseUrl);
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
  const html = await modFetchHtml(targetUrl, providerContext, signal, `${baseUrl}/`);
  if (!html) return [];
  return parseMoviesModPosts(cheerio, html, baseUrl);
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
  return searchMoviesMod(searchQuery, page, baseUrl, providerContext, signal);
};
