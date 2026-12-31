import { Post, ProviderContext } from "../types";
import {
  SmSeriesItem,
  appendQuery,
  buildQuery,
  encodeRef,
  formatStatusLabel,
  formatTypeLabel,
  getBaseUrl,
  getSetting,
  normalizeUrl,
  resolveAlternateSearchTerms,
  smGetJson,
} from "./helpers";

interface SmHomeResponse {
  carousel?: SmSeriesItem[];
  popular?: SmSeriesItem[];
  newSeries?: SmSeriesItem[];
  series?: SmSeriesItem[];
}

interface SmListResponse {
  series?: SmSeriesItem[];
}

function mapSeriesToPosts(
  items: SmSeriesItem[] | undefined,
  baseUrl: string,
): Post[] {
  if (!Array.isArray(items)) return [];
  const out: Post[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const slug = (item?.slug || item?.url || "").trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const title = (item?.title || slug).trim();
    const image = normalizeUrl(item?.coverUrl || item?.cover, baseUrl);
    const status = formatStatusLabel(item?.status);
    const latestCh = item?.latestChapters?.[0];
    const chNum = latestCh?.number ?? latestCh?.chapter;

    const parts: string[] = [];
    if (status) parts.push(status);
    if (chNum != null && String(chNum).trim()) {
      parts.push(`Ch. ${String(chNum).trim()}`);
    } else if (item?.rating && Number(item.rating) > 0) {
      parts.push(`★ ${Number(item.rating).toFixed(1)}`);
    }

    out.push({
      title,
      link: encodeRef({ k: "m", slug, t: title }),
      image,
      tag: parts.length > 0 ? parts.join(" • ") : "JP RAW",
      cornerTag: `${formatTypeLabel(item?.type)} RAW`,
    });
  }
  return out;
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
  const p = Math.max(1, page || 1);
  const f = (filter || "home:series").trim();

  if (f.startsWith("home:")) {
    const key = f.slice(5) as keyof SmHomeResponse;
    // Only Recent Updates (`series`) paginates on /api/home?page=N
    if (key !== "series" && p > 1) return [];
    const home = await smGetJson<SmHomeResponse>(
      `/api/home?page=${p}`,
      providerContext,
      signal,
    );
    return mapSeriesToPosts(home?.[key] || home?.series, baseUrl);
  }

  const qs = buildQuery([["page", p]]);
  const data = await smGetJson<SmListResponse>(
    appendQuery(f, qs),
    providerContext,
    signal,
  );
  return mapSeriesToPosts(data?.series, baseUrl);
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
  if (!q) return [];
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const enableFallback = await getSetting<boolean>(
    providerContext,
    "enableEnglishResolver",
    true,
  );

  const searchOne = async (term: string, pg: number): Promise<Post[]> => {
    try {
      const data = await smGetJson<SmListResponse>(
        `/api/search?${buildQuery([
          ["q", term],
          ["page", pg],
        ])}`,
        providerContext,
        signal,
      );
      return mapSeriesToPosts(data?.series, baseUrl);
    } catch {
      return [];
    }
  };

  const direct = await searchOne(q, p);
  if (direct.length > 0 || !enableFallback || p > 1) {
    return direct;
  }

  // Fallback cross-title lookup (EN/Romaji/Japanese via MangaDex) when native search returns 0
  const alts = await resolveAlternateSearchTerms(q, providerContext, signal);
  const combined: Post[] = [];
  const seen = new Set<string>();
  for (const term of alts) {
    const found = await searchOne(term, 1);
    for (const item of found) {
      if (seen.has(item.link)) continue;
      seen.add(item.link);
      combined.push(item);
    }
    if (combined.length >= 3) break;
  }
  return combined;
};
