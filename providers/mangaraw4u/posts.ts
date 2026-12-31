import { Post, ProviderContext } from "../types";
import {
  buildQuery,
  encodeRef,
  extractSlugFromUrl,
  getBaseUrl,
  getSetting,
  hasJapaneseChars,
  mr4uGetHtml,
  mr4uGetJson,
  pickImageUrl,
  resolveJapaneseSearchTerms,
} from "./helpers";

interface Mr4uSearchItem {
  id?: string | number;
  name?: string;
  slug?: string;
  cover_full_url?: string;
  latest_chapter?: { name?: string };
}

interface Mr4uSearchResponse {
  results?: Mr4uSearchItem[];
}

function parseCardsFromHtml(
  html: string,
  baseUrl: string,
  providerContext: ProviderContext,
): Post[] {
  const $ = providerContext.cheerio.load(html);
  const out: Post[] = [];
  const seen = new Set<string>();

  const cardSelectors = ".result-card, .popular-card";
  $(cardSelectors).each((_, el) => {
    const card = $(el);
    const href = card.attr("href") || card.find("a[href*='/manga/']").first().attr("href");
    const slug = extractSlugFromUrl(href);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const imgEl = card.find("img").first();
    const imgAttrs = (imgEl.attr() || {}) as Record<string, string | undefined>;
    const image = pickImageUrl(imgAttrs, baseUrl);
    const title = (
      card.find(".result-card-title, .card-title, h3").first().text() ||
      imgEl.attr("alt") ||
      slug
    )
      .replace(/\s+/g, " ")
      .trim();

    const chTag = card.find(".ch-tag, .meta-tag").first().text().trim();
    const timeTag = card.find(".meta-time, .result-card-detail-time").first().text().trim();
    const tagParts: string[] = [];
    if (chTag) tagParts.push(chTag);
    if (timeTag) tagParts.push(timeTag);

    out.push({
      title,
      link: encodeRef({ k: "m", slug, t: title }),
      image,
      tag: tagParts.length > 0 ? tagParts.join(" • ") : undefined,
      cornerTag: "RAW",
    });
  });

  return out;
}

function mapApiResultsToPosts(
  items: Mr4uSearchItem[] | undefined,
  baseUrl: string,
): Post[] {
  if (!Array.isArray(items)) return [];
  const out: Post[] = [];
  for (const item of items) {
    const slug = (item?.slug || "").trim();
    if (!slug) continue;
    const title = (item?.name || slug).trim();
    const rawImg = (item?.cover_full_url || "").trim();
    const image = /^https?:\/\//i.test(rawImg)
      ? rawImg
      : rawImg.startsWith("/")
        ? `${baseUrl}${rawImg}`
        : "";
    const ch = (item?.latest_chapter?.name || "").trim();
    out.push({
      title,
      link: encodeRef({ k: "m", slug, t: title }),
      image,
      tag: ch ? `JP RAW • ${ch}` : "JP RAW",
      cornerTag: "RAW",
    });
  }
  return out;
}

function appendPage(filter: string, page: number): string {
  const p = Math.max(1, page || 1);
  if (filter === "/" || !filter) {
    return p === 1 ? "/" : `/search?sort=-updated_at&page=${p}`;
  }
  if (p === 1) return filter;
  return filter.includes("?") ? `${filter}&page=${p}` : `${filter}?page=${p}`;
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
  const baseUrl = await getBaseUrl(providerContext);
  const path = appendPage(filter || "/", page);
  const html = await mr4uGetHtml(path, providerContext, signal);
  return parseCardsFromHtml(html, baseUrl, providerContext);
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
  const q = (searchQuery || "").trim();
  if (!q || (page || 1) > 1) return [];

  const baseUrl = await getBaseUrl(providerContext);
  const enableResolver = await getSetting<boolean>(
    providerContext,
    "enableEnglishResolver",
    true,
  );

  const searchOne = async (term: string): Promise<Post[]> => {
    try {
      const data = await mr4uGetJson<Mr4uSearchResponse>(
        `/api/search?${buildQuery([["q", term]])}`,
        providerContext,
        signal,
      );
      return mapApiResultsToPosts(data?.results, baseUrl);
    } catch {
      return [];
    }
  };

  // Run original query + optional English/Romaji -> Japanese title resolver in parallel
  const shouldResolve = enableResolver && !hasJapaneseChars(q);
  const [directPosts, resolvedTerms] = await Promise.all([
    searchOne(q),
    shouldResolve
      ? resolveJapaneseSearchTerms(q, providerContext, signal)
      : Promise.resolve([]),
  ]);

  const combined: Post[] = [];
  const seen = new Set<string>();
  const addAll = (list: Post[]) => {
    for (const p of list) {
      if (seen.has(p.link)) continue;
      seen.add(p.link);
      combined.push(p);
    }
  };

  addAll(directPosts);

  if (resolvedTerms.length > 0 && directPosts.length < 5) {
    // Query resolved Japanese/Romaji terms sequentially (max 2) to stay polite to the PHP origin
    for (const term of resolvedTerms.slice(0, 2)) {
      const extra = await searchOne(term);
      addAll(extra);
      if (combined.length >= 3) break;
    }
  }

  return combined;
};
