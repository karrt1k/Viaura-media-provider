import { Post, ProviderContext } from "../types";
import {
  AlphaPostRef,
  alphaFetchHtml,
  alphaFetchPublicText,
  cleanText,
  encodeRef,
  extractAnimeId,
  normalizeUrl,
} from "./helpers";

function makePost(
  id: string,
  title: string,
  image: string,
  baseUrl: string,
): Post | null {
  const cleanTitle = cleanText(title);
  if (!id || !cleanTitle) return null;
  const poster = normalizeUrl(image, baseUrl);
  return {
    title: cleanTitle,
    image: poster,
    link: encodeRef<AlphaPostRef>("alpha_post", {
      id,
      title: cleanTitle,
      poster,
    }),
  };
}

function dedupePosts(items: Post[]): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  for (const p of items) {
    const refId = extractAnimeId(p.link) || p.link;
    if (!refId || seen.has(refId)) continue;
    seen.add(refId);
    out.push(p);
  }
  return out;
}

export function parseRssPosts(xml: string, baseUrl: string): Post[] {
  const out: Post[] = [];
  const seen = new Set<string>();
  const itemMatches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const m of itemMatches) {
    const block = m[1];
    const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkM = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const descM = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);

    const rawLink = cleanText(linkM?.[1] || "");
    const id = extractAnimeId(rawLink);
    if (!id || seen.has(id)) continue;

    let rawTitle = cleanText(titleM?.[1] || "");
    // Clean trailing episode badge from RSS titles while keeping core title clear
    rawTitle = rawTitle.replace(/\s*-\s*Episode\s+\d+(?:\s*\[[^\]]*\])?$/i, "").trim();

    const descRaw = (descM?.[1] || "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    const imgM =
      descRaw.match(/<img[^>]+src=["']([^"']+)["']/i) ||
      block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
    const poster = normalizeUrl(imgM?.[1] || "", baseUrl);

    const post = makePost(id, rawTitle, poster, baseUrl);
    if (post) {
      seen.add(id);
      out.push(post);
    }
  }
  return out;
}

export function parseHtmlPosts(
  html: string,
  baseUrl: string,
  cheerio: ProviderContext["cheerio"],
): Post[] {
  const $ = cheerio.load(html);
  const items: Post[] = [];
  const seen = new Set<string>();

  const pushCard = (id: string, title: string, img: string) => {
    if (!id || seen.has(id)) return;
    const p = makePost(id, title, img, baseUrl);
    if (p) {
      seen.add(id);
      items.push(p);
    }
  };

  // Search results (a.search-card)
  $("a.search-card[href*='/anime/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    const id = extractAnimeId(href);
    const img =
      $(el).find("img.search-card-image").attr("src") ||
      $(el).find("img").attr("src") ||
      "";
    const title =
      $(el).find(".search-card-title").text() ||
      $(el).find("img").attr("alt") ||
      "";
    pushCard(id, title, img);
  });

  // Browse / A-Z / Genre grid (a.browse-preview-inner)
  $("a.browse-preview-inner[href*='/anime/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    const id = extractAnimeId(href);
    const img = $(el).find("img").attr("src") || "";
    const title =
      $(el).find(".browse-preview-title").text() ||
      $(el).find("img").attr("alt") ||
      "";
    pushCard(id, title, img);
  });

  // Airing schedule cards (.episodes-card)
  $(".episodes-card").each((_, el) => {
    const href =
      $(el).find("a.airing-title-link").attr("href") ||
      $(el).find("a[href*='/anime/']").first().attr("href") ||
      "";
    const id = extractAnimeId(href);
    const img = $(el).find("img").attr("src") || "";
    const title =
      $(el).find("a.airing-title-link").text() ||
      $(el).find("h3").text() ||
      $(el).find("img").attr("alt") ||
      "";
    pushCard(id, title, img);
  });

  // Home cards (.anime-card & .mini-item)
  $(".anime-card").each((_, el) => {
    const href = $(el).find("a[href*='/anime/']").first().attr("href") || "";
    const id = extractAnimeId(href);
    const img = $(el).find("img").attr("src") || "";
    const title =
      $(el).find("h4 a").text() ||
      $(el).find("a[href*='/anime/']").last().text() ||
      $(el).find("img").attr("alt") ||
      "";
    pushCard(id, title, img);
  });

  $(".mini-item").each((_, el) => {
    const href = $(el).find("a[href*='/anime/']").first().attr("href") || "";
    const id = extractAnimeId(href);
    const img = $(el).find("img").attr("src") || "";
    const title =
      $(el).find("a[href*='/anime/']").last().text() ||
      $(el).find("img").attr("alt") ||
      "";
    pushCard(id, title, img);
  });

  return dedupePosts(items);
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

  if (filter.startsWith("rss:")) {
    if (page > 1) return [];
    const sub = filter.slice("rss:".length);
    const pathMap: Record<string, string> = {
      latest: "/latest/rss",
      airing: "/airing/rss",
      "airing-sub": "/airing/rss/sub",
      "airing-dual": "/airing/rss/dual",
    };
    const path = pathMap[sub] || "/latest/rss";
    const { text, baseUrl } = await alphaFetchPublicText(
      path,
      providerContext,
      signal,
    );
    return text ? parseRssPosts(text, baseUrl) : [];
  }

  let route = "/anime?page=" + page;
  if (filter === "home") {
    if (page > 1) return [];
    route = "/";
  } else if (filter === "airing:sub") {
    if (page > 1) return [];
    route = "/airing/sub";
  } else if (filter === "airing:dual") {
    if (page > 1) return [];
    route = "/airing/dual";
  } else if (filter === "browse:recent") {
    route = `/anime?page=${page}`;
  } else if (filter === "browse:a-z") {
    route = `/anime?sort=a-z&page=${page}`;
  } else if (filter.startsWith("genre:")) {
    const genre = filter.slice("genre:".length).trim();
    route = `/anime?genre=${encodeURIComponent(genre)}&page=${page}`;
  }

  const res = await alphaFetchHtml(route, providerContext, signal, {
    allowWebView: true,
  });
  if (!res.html) return [];
  return parseHtmlPosts(res.html, res.baseUrl, cheerio);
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
  if (!q || page > 1) return [];

  const { cheerio } = providerContext;
  const res = await alphaFetchHtml(
    `/search?q=${encodeURIComponent(q)}`,
    providerContext,
    signal,
    { allowWebView: true },
  );
  if (res.html) {
    const posts = parseHtmlPosts(res.html, res.baseUrl, cheerio);
    if (posts.length > 0) return posts;
  }

  // Fallback to search_suggestions JSON if HTML search had no cards
  const sug = await alphaFetchPublicText(
    `/search_suggestions?q=${encodeURIComponent(q)}`,
    providerContext,
    signal,
  );
  if (sug.text) {
    try {
      const parsed = JSON.parse(sug.text) as {
        suggestions?: { name?: string; url?: string; image?: string }[];
      };
      const out: Post[] = [];
      for (const s of parsed.suggestions || []) {
        const id = extractAnimeId(s.url || "");
        const p = makePost(id, s.name || "", s.image || "", sug.baseUrl);
        if (p) out.push(p);
      }
      return dedupePosts(out);
    } catch {
      return [];
    }
  }

  return [];
};
