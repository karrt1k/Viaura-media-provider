import { Info, Link, ProviderContext } from "../types";
import {
  AniListMediaItem,
  cleanSynopsis,
  decodeRef,
  encodeRef,
  getApiBase,
  getSetting,
  queryAniListGraphQL,
  SITE_ORIGIN,
  siteHeaders,
} from "./helpers";

interface AnimetsuApiInfo {
  id?: string;
  anilist_id?: number;
  mal_id?: number | null;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  description?: string | null;
  synopsis?: string | null;
  format?: string | null;
  seasonYear?: number | null;
  year?: number | null;
  episodes?: number | null;
  total_eps?: number | null;
  duration?: number | null;
  averageScore?: number | null;
  genres?: string[];
  cover_image?: {
    extraLarge?: string | null;
    large?: string | null;
  };
  banner_image?: string | null;
  hasSub?: boolean;
  hasDub?: boolean;
  error?: string;
}

const META_GQL = `
query($id:Int){
  Media(id:$id,type:ANIME){
    id
    idMal
    title{english romaji native}
    description(asHtml:false)
    format
    status
    seasonYear
    episodes
    duration
    averageScore
    genres
    coverImage{extraLarge large}
    bannerImage
    studios(isMain:true){nodes{name}}
    relations{
      edges{
        relationType
        node{
          id
          idMal
          format
          status
          seasonYear
          episodes
          duration
          title{english romaji native}
        }
      }
    }
  }
}`;

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  provider?: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const ref = decodeRef(link);
  if (!ref || !ref.id) {
    throw new Error("Invalid Animetsu link reference");
  }

  const mergeSeasons = await getSetting<boolean>(
    providerContext,
    "mergeSeasons",
    true,
  );
  const apiBase = await getApiBase(providerContext);

  const [apiRes, gqlRes] = await Promise.allSettled([
    providerContext.axios.get<AnimetsuApiInfo>(`${apiBase}/info/${ref.id}`, {
      headers: siteHeaders(providerContext),
      timeout: 5500,
    }),
    queryAniListGraphQL<{ Media?: AniListMediaItem }>(
      META_GQL,
      { id: ref.id },
      providerContext,
    ),
  ]);

  const rawApi =
    apiRes.status === "fulfilled"
      ? typeof apiRes.value.data === "string"
        ? (JSON.parse(apiRes.value.data) as AnimetsuApiInfo)
        : apiRes.value.data
      : null;
  const apiInfo = rawApi && !rawApi.error ? rawApi : null;
  const gqlInfo = gqlRes.status === "fulfilled" ? gqlRes.value?.Media || null : null;

  const anilistId = apiInfo?.anilist_id || gqlInfo?.id || ref.id;
  const malId = apiInfo?.mal_id || gqlInfo?.idMal || ref.malId;
  const title = (
    apiInfo?.title?.english ||
    gqlInfo?.title?.english ||
    apiInfo?.title?.romaji ||
    gqlInfo?.title?.romaji ||
    ref.title ||
    "Untitled"
  ).trim();

  const rawImage =
    gqlInfo?.coverImage?.extraLarge ||
    gqlInfo?.coverImage?.large ||
    apiInfo?.cover_image?.extraLarge ||
    apiInfo?.cover_image?.large ||
    apiInfo?.banner_image ||
    gqlInfo?.bannerImage ||
    "";
  const image = rawImage.startsWith("/")
    ? `${SITE_ORIGIN}${rawImage}`
    : rawImage;

  const synopsis = cleanSynopsis(
    gqlInfo?.description || apiInfo?.description || apiInfo?.synopsis,
  );
  const score = apiInfo?.averageScore || gqlInfo?.averageScore || 0;
  const rating = score > 0 ? (score / 10).toFixed(1) : undefined;

  const genresList = gqlInfo?.genres || apiInfo?.genres || [];
  const tagSet = new Set<string>(genresList);
  tagSet.add("Japanese (Sub)");
  if (apiInfo?.hasDub !== false) tagSet.add("English (Dub)");
  const tags = Array.from(tagSet);

  const cast = (gqlInfo?.studios?.nodes || [])
    .map((n) => (n?.name || "").trim())
    .filter(Boolean);

  const format = String(
    gqlInfo?.format || apiInfo?.format || "",
  ).toUpperCase();
  const epCount =
    gqlInfo?.episodes || apiInfo?.total_eps || apiInfo?.episodes || 0;
  const isMovie = format === "MOVIE" && epCount <= 1;

  const durMin = gqlInfo?.duration || apiInfo?.duration || 0;
  const durSec = durMin > 0 ? durMin * 60 : ref.dur || 1440;

  const webUrl = `${SITE_ORIGIN}/anime/${anilistId}`;
  const linkList: Link[] = [];

  if (isMovie) {
    linkList.push({
      title: "Watch Movie • Japanese (Sub) & English (Dub)",
      quality: "1080",
      directLinks: [
        {
          title,
          link: encodeRef({
            id: anilistId,
            malId: malId || undefined,
            title,
            ep: 1,
            dur: durSec,
          }),
          type: "movie",
          image,
        },
      ],
    });
  } else {
    const seasonEntries: {
      id: number;
      year: number;
      title: string;
      epLabel: string;
      episodesLink: string;
    }[] = [];
    const seenIds = new Set<number>([anilistId]);

    seasonEntries.push({
      id: anilistId,
      year: gqlInfo?.seasonYear || apiInfo?.seasonYear || apiInfo?.year || 2000,
      title,
      epLabel: epCount > 0 ? ` (${epCount} Episodes)` : "",
      episodesLink: encodeRef({
        id: anilistId,
        malId: malId || undefined,
        title,
        dur: durSec,
      }),
    });

    if (mergeSeasons && gqlInfo?.relations?.edges) {
      for (const edge of gqlInfo.relations.edges) {
        const relType = edge?.relationType;
        const node = edge?.node;
        if (!node || !node.id || seenIds.has(node.id)) continue;
        if (relType !== "PREQUEL" && relType !== "SEQUEL") continue;
        const relFormat = String(node.format || "").toUpperCase();
        if (relFormat !== "TV" && relFormat !== "ONA") continue;

        seenIds.add(node.id);
        const relTitle = (
          node.title?.english ||
          node.title?.romaji ||
          node.title?.native ||
          `Season ${seasonEntries.length + 1}`
        ).trim();
        const relDur = node.duration ? node.duration * 60 : durSec;
        seasonEntries.push({
          id: node.id,
          year: node.seasonYear || 2000,
          title: relTitle,
          epLabel: node.episodes ? ` (${node.episodes} Eps)` : "",
          episodesLink: encodeRef({
            id: node.id,
            malId: node.idMal || undefined,
            title: relTitle,
            dur: relDur,
          }),
        });
      }
    }

    seasonEntries.sort((a, b) => a.year - b.year || a.id - b.id);
    if (seasonEntries.length === 1) {
      linkList.push({
        title: `Season 1${seasonEntries[0].epLabel}`,
        episodesLink: seasonEntries[0].episodesLink,
      });
    } else {
      seasonEntries.forEach((s, idx) => {
        linkList.push({
          title: `Season ${idx + 1}: ${s.title}${s.epLabel}`,
          episodesLink: s.episodesLink,
        });
      });
    }
  }

  return {
    title,
    synopsis,
    image,
    poster: image,
    isAnime: true,
    imdbId: "",
    malId: malId ? String(malId) : undefined,
    anilistId: String(anilistId),
    type: isMovie ? "movie" : "series",
    tags: tags.length > 0 ? tags : undefined,
    cast: cast.length > 0 ? cast : undefined,
    rating,
    webUrl,
    linkList,
  };
};
