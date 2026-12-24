import { Post, ProviderContext } from "../types";
import {
  AniListMediaItem,
  encodeRef,
  getApiBase,
  queryAniListGraphQL,
  siteHeaders,
} from "./helpers";

interface RecentItem {
  anilist_id?: number;
  id?: string | number;
  mal_id?: number | null;
  ep_num?: number;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  cover_image?: {
    extraLarge?: string | null;
    large?: string | null;
  };
  ep_image?: string | null;
  is_adult?: boolean;
  format?: string;
}

const CATALOG_GQL = `
query($page:Int,$perPage:Int,$sort:[MediaSort],$status:MediaStatus,$format:MediaFormat,$genre:String,$search:String){
  Page(page:$page,perPage:$perPage){
    media(type:ANIME,isAdult:false,sort:$sort,status:$status,format:$format,genre:$genre,search:$search){
      id
      idMal
      format
      status
      seasonYear
      episodes
      duration
      title{english romaji native}
      coverImage{extraLarge large}
    }
  }
}`;

function mapAniListToPosts(items: AniListMediaItem[]): Post[] {
  const posts: Post[] = [];
  const seen = new Set<number>();
  for (const item of items) {
    if (!item?.id || item.isAdult || seen.has(item.id)) continue;
    seen.add(item.id);
    const title = (
      item.title?.english ||
      item.title?.romaji ||
      item.title?.native ||
      "Untitled"
    ).trim();
    const image =
      item.coverImage?.extraLarge || item.coverImage?.large || "";
    const tagParts: string[] = [];
    if (item.format) tagParts.push(item.format);
    if (item.episodes && item.episodes > 0) {
      tagParts.push(`${item.episodes} Eps`);
    } else if (item.status === "RELEASING") {
      tagParts.push("Airing");
    }
    posts.push({
      title,
      link: encodeRef({
        id: item.id,
        malId: item.idMal || undefined,
        title,
        dur: item.duration ? item.duration * 60 : 1440,
      }),
      image,
      tag: tagParts.join(" • ") || undefined,
    });
  }
  return posts;
}

export const getPosts = async function ({
  filter,
  page = 1,
  signal,
  providerContext,
}: {
  filter: string;
  page?: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  if (filter === "anilist:RECENT") {
    try {
      const base = await getApiBase(providerContext);
      const res = await providerContext.axios.get<{ results?: RecentItem[] }>(
        `${base}/recent?page=${page}&per_page=24`,
        {
          headers: siteHeaders(providerContext),
          timeout: 8000,
          signal,
        },
      );
      const data =
        typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      const results = Array.isArray(data?.results) ? data.results : [];
      const posts: Post[] = [];
      const seen = new Set<number>();
      for (const item of results) {
        const aid = Number(item.anilist_id || 0);
        if (!aid || item.is_adult || seen.has(aid)) continue;
        seen.add(aid);
        const title = (
          item.title?.english ||
          item.title?.romaji ||
          item.title?.native ||
          "Untitled"
        ).trim();
        const rawImg =
          item.cover_image?.extraLarge ||
          item.cover_image?.large ||
          item.ep_image ||
          "";
        const image = rawImg.startsWith("/")
          ? `https://animetsu.site${rawImg}`
          : rawImg;
        posts.push({
          title,
          link: encodeRef({
            id: aid,
            malId: item.mal_id ? Number(item.mal_id) : undefined,
            title,
          }),
          image,
          tag: item.ep_num ? `Ep ${item.ep_num}` : item.format || undefined,
        });
      }
      if (posts.length > 0) return posts;
    } catch {
      // Fall back to AniList RELEASING query below
    }
  }

  const vars: Record<string, unknown> = { page, perPage: 24 };
  if (filter.startsWith("anilist_genre:")) {
    vars.genre = filter.slice("anilist_genre:".length);
    vars.sort = ["TRENDING_DESC"];
  } else {
    const key = filter.replace(/^anilist:/, "");
    if (key === "POPULARITY_DESC") vars.sort = ["POPULARITY_DESC"];
    else if (key === "SCORE_DESC") vars.sort = ["SCORE_DESC"];
    else if (key === "RELEASING" || key === "RECENT") {
      vars.status = "RELEASING";
      vars.sort = ["TRENDING_DESC"];
    } else if (key === "NOT_YET_RELEASED") {
      vars.status = "NOT_YET_RELEASED";
      vars.sort = ["POPULARITY_DESC"];
    } else if (key === "MOVIE") {
      vars.format = "MOVIE";
      vars.sort = ["TRENDING_DESC"];
    } else if (key === "TV") {
      vars.format = "TV";
      vars.sort = ["TRENDING_DESC"];
    } else {
      vars.sort = ["TRENDING_DESC"];
    }
  }

  const data = await queryAniListGraphQL<{
    Page?: { media?: AniListMediaItem[] };
  }>(CATALOG_GQL, vars, providerContext, signal);
  return mapAniListToPosts(data?.Page?.media || []);
};

export const getSearchPosts = async function ({
  searchQuery,
  page = 1,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page?: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const q = searchQuery.trim();
  if (!q) return [];
  const data = await queryAniListGraphQL<{
    Page?: { media?: AniListMediaItem[] };
  }>(
    CATALOG_GQL,
    { page, perPage: 24, search: q, sort: ["SEARCH_MATCH"] },
    providerContext,
    signal,
  );
  return mapAniListToPosts(data?.Page?.media || []);
};
