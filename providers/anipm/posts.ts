import { Post, ProviderContext } from "../types";
import {
  AniPmAnimeItem,
  encodeRef,
  fetchAniPmJson,
  normalizeUrl,
} from "./helpers";

interface AniPmListResponse {
  items?: AniPmAnimeItem[];
}

function mapItemsToPosts(
  items: AniPmAnimeItem[] | undefined,
  baseUrl: string,
): Post[] {
  if (!Array.isArray(items)) return [];
  const posts: Post[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (!item || !item.id || !item.title || item.adult) continue;
    const source: "settlar" | "anilist" =
      item.source === "anilist" ? "anilist" : "settlar";
    const key = `${source}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const anilistId = item.anilistId
      ? parseInt(String(item.anilistId), 10)
      : source === "anilist"
        ? item.id > 1000000
          ? item.id - 1000000
          : item.id
        : undefined;
    const effectiveId =
      source === "anilist" && anilistId ? anilistId : item.id;
    const malId = item.malId ? parseInt(String(item.malId), 10) : undefined;

    const tagParts: string[] = [];
    if (item.score && Number(item.score) > 0) {
      tagParts.push(`★ ${Number(item.score).toFixed(1)}`);
    }
    if (item.subCount) tagParts.push(`Sub ${item.subCount}`);
    if (item.dubCount) tagParts.push(`Dub ${item.dubCount}`);

    const cornerTag =
      item.type === "MOVIE"
        ? "Movie"
        : item.dubCount && Number(item.dubCount) > 0
          ? "Sub/Dub"
          : "Sub";

    posts.push({
      title: item.title.trim(),
      link: encodeRef({
        id: effectiveId,
        source,
        slug: item.slug || undefined,
        anilistId: Number.isFinite(anilistId) ? anilistId : undefined,
        malId: Number.isFinite(malId) ? malId : undefined,
        title: item.title.trim(),
      }),
      image: normalizeUrl(item.poster, baseUrl),
      tag: tagParts.length > 0 ? tagParts.join(" • ") : undefined,
      cornerTag,
    });
  }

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
  const p = Math.max(1, page || 1);
  const rawFilter = filter || "/api/anime/browse?sort=trending";
  const sep = rawFilter.includes("?") ? "&" : "?";
  const apiPath = /[?&]page=\d+/i.test(rawFilter)
    ? rawFilter.replace(/([?&]page=)\d+/i, `$1${p}`)
    : `${rawFilter}${sep}page=${p}`;

  const { data, baseUrl } = await fetchAniPmJson<AniPmListResponse>(
    apiPath,
    providerContext,
    signal,
  );
  return mapItemsToPosts(data?.items, baseUrl);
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
  const p = Math.max(1, page || 1);
  const apiPath = `/api/anime/search?q=${encodeURIComponent(q)}&page=${p}`;
  const { data, baseUrl } = await fetchAniPmJson<AniPmListResponse>(
    apiPath,
    providerContext,
    signal,
  );
  return mapItemsToPosts(data?.items, baseUrl);
};
