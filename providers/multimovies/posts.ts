import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  cleanTitle,
  getBaseUrl,
  normalizeUrl,
} from "./helpers";

function parseCards(
  cheerio: ProviderContext["cheerio"],
  html: string,
  baseUrl: string,
): Post[] {
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  $("article.poster-card").each((_, el) => {
    const card = $(el);
    const anchor = card.find("a.poster-art[href], a[href]").first();
    const rawHref = anchor.attr("href") || "";
    const link = normalizeUrl(rawHref, baseUrl);
    if (!link || seen.has(link)) return;
    if (!/\/(?:movie|series)\//i.test(link)) return;

    const imgEl = card.find("img").first();
    const image = normalizeUrl(
      imgEl.attr("data-src") || imgEl.attr("src"),
      baseUrl,
    );

    const rawTitle =
      anchor.attr("aria-label") ||
      card.find(".poster-title, h3, h2").first().text() ||
      imgEl.attr("alt") ||
      "";
    const title = cleanTitle(rawTitle);
    if (!title) return;

    const rating = card
      .find(".poster-rating")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .trim();
    const isSeries = /\/series\//i.test(link);

    seen.add(link);
    posts.push({
      title,
      link,
      image,
      tag: rating || undefined,
      cornerTag: isSeries ? "Series" : undefined,
    });
  });

  return posts;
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
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const url = buildPaginatedUrl(baseUrl, filter || "/catalog?sort=latest", page);

  try {
    const res = await axios.get<string>(url, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
      signal,
    });
    return parseCards(cheerio, res.data, baseUrl);
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 404) return [];
    throw err;
  }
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
  const q = searchQuery.trim();
  if (!q) return [];
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const url =
    p === 1
      ? `${baseUrl}/search?q=${encodeURIComponent(q)}`
      : `${baseUrl}/search?q=${encodeURIComponent(q)}&page=${p}`;

  try {
    const res = await axios.get<string>(url, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
      signal,
    });
    return parseCards(cheerio, res.data, baseUrl);
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 404) return [];
    throw err;
  }
};
