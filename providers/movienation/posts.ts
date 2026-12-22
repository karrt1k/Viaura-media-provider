import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  cleanPostTitle,
  getBaseUrl,
  normalizeUrl,
} from "./helpers";

function parseMovieNationCards(
  cheerio: ProviderContext["cheerio"],
  html: string,
  baseUrl: string,
): Post[] {
  const $ = cheerio.load(html);
  const posts: Post[] = [];
  const seen = new Set<string>();

  const cardAnchors = $(
    "a.wp-dle-generated-card, #moviesGridMain a[href], .movies-grid a[href], .poster-card",
  );

  cardAnchors.each((_, el) => {
    const node = $(el);
    const anchor = node.is("a") ? node : node.closest("a[href]");
    const rawHref = anchor.attr("href") || node.find("a[href]").first().attr("href");
    const link = normalizeUrl(rawHref, baseUrl);
    if (!link || seen.has(link)) return;
    if (
      /\/(tags|category|page)\//i.test(link) ||
      /\?(?:s|do)=/i.test(link)
    ) {
      return;
    }

    const imgEl = node.find("img").first();
    const image = normalizeUrl(
      imgEl.attr("data-src") || imgEl.attr("data-lazy-src") || imgEl.attr("src"),
      baseUrl,
    );

    const rawTitle =
      anchor.attr("data-title") ||
      node.find(".poster-title").first().text() ||
      anchor.attr("title") ||
      imgEl.attr("alt") ||
      "";
    const title = cleanPostTitle(rawTitle);
    if (!title) return;

    seen.add(link);
    posts.push({ title, link, image });
  });

  return posts;
}

export async function searchMovieNation(
  query: string,
  page: number,
  baseUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Post[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const p = Math.max(1, page || 1);
  const body =
    `do=search&subaction=search&full_search=0&search_start=${p}` +
    `&result_from=${(p - 1) * 20 + 1}&story=${encodeURIComponent(query)}`;

  try {
    const res = await axios.post<string>(`${baseUrl}/`, body, {
      headers: {
        ...commonHeaders,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
      },
      signal,
    });
    const parsed = parseMovieNationCards(cheerio, res.data, baseUrl);
    if (parsed.length > 0 || p > 1) return parsed;
  } catch {
    // Fall back to GET search if POST fails
  }

  try {
    const fallbackUrl =
      p === 1
        ? `${baseUrl}/?s=${encodeURIComponent(query)}`
        : `${baseUrl}/page/${p}/?s=${encodeURIComponent(query)}`;
    const res = await axios.get<string>(fallbackUrl, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
      signal,
    });
    return parseMovieNationCards(cheerio, res.data, baseUrl);
  } catch {
    return [];
  }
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
  const p = Math.max(1, page || 1);

  const sMatch = (filter || "").match(/[?&]s=([^&]+)/);
  if (sMatch && p > 1) {
    return searchMovieNation(
      decodeURIComponent(sMatch[1]),
      p,
      baseUrl,
      providerContext,
      signal,
    );
  }

  const url = buildPaginatedUrl(baseUrl, filter || "/", p);
  try {
    const res = await axios.get<string>(url, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
      signal,
    });
    return parseMovieNationCards(cheerio, res.data, baseUrl);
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
  const baseUrl = await getBaseUrl(providerContext);
  return searchMovieNation(q, page, baseUrl, providerContext, signal);
};
