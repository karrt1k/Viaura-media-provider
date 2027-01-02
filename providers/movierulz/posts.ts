import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  fetchHtml,
  getBaseUrl,
  parseFilmCards,
} from "./helpers";

export const getPosts = async function ({
  filter,
  page,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = buildPaginatedUrl(baseUrl, filter || "/", page || 1);
  const html = await fetchHtml(url, providerContext, `${baseUrl}/`, signal);
  return parseFilmCards(html, baseUrl, providerContext);
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const q = (searchQuery || "").trim();
  if (!q) return [];
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const candidates =
    p === 1
      ? [
          `${baseUrl}/search_movies?s=${encodeURIComponent(q)}`,
          `${baseUrl}/?s=${encodeURIComponent(q)}`,
        ]
      : [`${baseUrl}/page/${p}/?s=${encodeURIComponent(q)}`];

  for (const url of candidates) {
    try {
      const html = await fetchHtml(url, providerContext, `${baseUrl}/`, signal);
      const posts = parseFilmCards(html, baseUrl, providerContext);
      if (posts.length > 0) return posts;
    } catch {
      // Search endpoint may be blocked by CDN rules; fall back below
    }
  }

  // Fallback: match across home + recent language pages (only on page 1)
  if (p !== 1) return [];
  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];
  const fallbackPages = [
    `${baseUrl}/`,
    `${baseUrl}/language/hindi-dubbed`,
    `${baseUrl}/language/telugu-dubbed`,
    `${baseUrl}/language/tamil-dubbed`,
    `${baseUrl}/category/bollywood-movies-2026`,
  ];
  const settled = await Promise.allSettled(
    fallbackPages.map((u) => fetchHtml(u, providerContext, `${baseUrl}/`, signal)),
  );
  const seen = new Set<string>();
  const matched: Post[] = [];
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const post of parseFilmCards(r.value, baseUrl, providerContext)) {
      if (seen.has(post.link)) continue;
      const low = post.title.toLowerCase();
      if (terms.every((t) => low.includes(t))) {
        seen.add(post.link);
        matched.push(post);
      }
    }
  }
  return matched;
};
