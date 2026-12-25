import { Post, ProviderContext } from "../types";
import {
  decodeSvelteKitDevalue,
  encodeRef,
  getPrimaryBase,
  pickCover,
  pickTitle,
  ReanimeAnimeItem,
  reanimeFetchJson,
} from "./helpers";

function itemToPost(it: ReanimeAnimeItem): Post | null {
  if (!it?.anime_id) return null;
  const title = pickTitle(it.title, it.anime_id);
  const image = pickCover(it.cover_image);
  if (!image) return null;

  const eps = Number(it.episodes_total || it.episodes || it.episode || 0);
  const sub = Number(it.subbed || 0);
  const dub = Number(it.dubbed || 0);
  const score = it.average_score
    ? `${(it.average_score / 10).toFixed(1)}`
    : "";

  const badges: string[] = [];
  if (it.format) badges.push(it.format);
  if (sub > 0 && dub > 0) badges.push("Sub/Dub");
  else if (dub > 0) badges.push("Dub");
  else if (sub > 0) badges.push("Sub");
  if (eps > 0) badges.push(`${eps} Eps`);
  else if (it.episode && it.episode > 0) badges.push(`Ep ${it.episode}`);

  return {
    title,
    link: encodeRef({
      slug: it.anime_id,
      id: Number(it.anilist_id || 0),
      malId: Number(it.mal_id || 0),
      title,
      hasSub: sub > 0 || dub === 0,
      hasDub: dub > 0,
    }),
    image,
    tag: badges.join(" • ") || undefined,
    cornerTag: score ? `★ ${score}` : undefined,
  };
}

interface HomeApiResp {
  data?: ReanimeAnimeItem[];
  results?: ReanimeAnimeItem[];
  has_more?: boolean;
  next_cursor?: string;
}

interface SearchApiResp {
  results?: ReanimeAnimeItem[];
  total?: number;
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
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const pageNum = Math.max(1, page || 1);
  const limit = 24;
  const offset = (pageNum - 1) * limit;

  let items: ReanimeAnimeItem[] = [];

  if (filter === "home:trending") {
    if (pageNum === 1) {
      const ssr = await reanimeFetchJson<{
        nodes?: { type?: string; data?: unknown[] }[];
      }>("/home/__data.json", providerContext, signal, 8000);
      const dataArr = ssr?.data?.nodes?.[1]?.data;
      if (Array.isArray(dataArr)) {
        const root = decodeSvelteKitDevalue(dataArr) as {
          homeData?: { trending?: ReanimeAnimeItem[] };
        } | null;
        if (Array.isArray(root?.homeData?.trending)) {
          items = root.homeData.trending;
        }
      }
    }
    if (items.length === 0) {
      const sr = await reanimeFetchJson<SearchApiResp>(
        `/api/v1/search?sort=popularity&limit=${limit}&offset=${offset}`,
        providerContext,
        signal,
      );
      items = sr?.data?.results || [];
    }
  } else if (
    filter === "home:latest-aired" ||
    filter === "home:new-on-site" ||
    filter === "home:upcoming"
  ) {
    const endpoint = filter.slice("home:".length);
    if (pageNum === 1) {
      const hr = await reanimeFetchJson<HomeApiResp>(
        `/api/v1/home/${endpoint}?limit=${limit}`,
        providerContext,
        signal,
      );
      items = hr?.data?.data || hr?.data?.results || [];
    } else {
      // Walk cursor cleanly for subsequent pages
      let cursor = "";
      for (let p = 1; p <= pageNum; p++) {
        const q = cursor
          ? `/api/v1/home/${endpoint}?limit=${limit}&cursor=${encodeURIComponent(cursor)}`
          : `/api/v1/home/${endpoint}?limit=${limit}`;
        const hr = await reanimeFetchJson<HomeApiResp>(
          q,
          providerContext,
          signal,
        );
        const batch = hr?.data?.data || hr?.data?.results || [];
        if (p === pageNum) {
          items = batch;
          break;
        }
        cursor = hr?.data?.next_cursor || "";
        if (!cursor) {
          items = [];
          break;
        }
      }
    }
  } else if (filter.startsWith("genre:")) {
    const g = filter.slice("genre:".length);
    const sr = await reanimeFetchJson<SearchApiResp>(
      `/api/v1/search?genre=${encodeURIComponent(g)}&limit=${limit}&offset=${offset}`,
      providerContext,
      signal,
    );
    items = sr?.data?.results || [];
  } else if (filter === "search:movie") {
    const sr = await reanimeFetchJson<SearchApiResp>(
      `/api/v1/search?format=MOVIE&limit=${limit}&offset=${offset}`,
      providerContext,
      signal,
    );
    items = sr?.data?.results || [];
  } else if (filter === "search:tv") {
    const sr = await reanimeFetchJson<SearchApiResp>(
      `/api/v1/search?format=TV&limit=${limit}&offset=${offset}`,
      providerContext,
      signal,
    );
    items = sr?.data?.results || [];
  } else if (filter === "search:airing-tv") {
    const sr = await reanimeFetchJson<SearchApiResp>(
      `/api/v1/search?format=TV&status=RELEASING&limit=${limit}&offset=${offset}`,
      providerContext,
      signal,
    );
    items = sr?.data?.results || [];
  } else {
    const sr = await reanimeFetchJson<SearchApiResp>(
      `/api/v1/search?sort=popularity&limit=${limit}&offset=${offset}`,
      providerContext,
      signal,
    );
    items = sr?.data?.results || [];
  }

  void getPrimaryBase;
  const out: Post[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it?.anime_id || seen.has(it.anime_id)) continue;
    seen.add(it.anime_id);
    const p = itemToPost(it);
    if (p) out.push(p);
  }
  return out;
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
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const q = String(searchQuery || "").trim();
  if (!q) return [];
  const pageNum = Math.max(1, page || 1);
  const limit = 24;
  const offset = (pageNum - 1) * limit;

  const sr = await reanimeFetchJson<SearchApiResp>(
    `/api/v1/search?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`,
    providerContext,
    signal,
  );
  const items = sr?.data?.results || [];
  const out: Post[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it?.anime_id || seen.has(it.anime_id)) continue;
    seen.add(it.anime_id);
    const p = itemToPost(it);
    if (p) out.push(p);
  }
  return out;
};
