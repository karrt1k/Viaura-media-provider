import { Info, Link, ProviderContext } from "../types";
import {
  AniPmAnimeItem,
  cleanSynopsis,
  decodeRef,
  encodeRef,
  fetchAniPmJson,
  getSetting,
  normalizeUrl,
} from "./helpers";

interface AniPmRelation {
  id: number;
  anilistId?: string | number | null;
  malId?: string | number | null;
  source?: string;
  relation?: string;
  title?: string;
  type?: string;
  year?: number;
  episodeCount?: number;
  routeId?: string;
}

interface AniPmEpisodeRaw {
  number: number;
  title?: string;
  description?: string;
  thumbnail?: string;
  runtimeSeconds?: number;
  runtime?: number;
}

interface AniPmDetail extends AniPmAnimeItem {
  logo?: string | null;
  heroBackdrop?: string | null;
  episodes?: AniPmEpisodeRaw[];
  relations?: AniPmRelation[];
}

function parseDurationMinutes(dur: string | number | null | undefined): number {
  if (typeof dur === "number" && Number.isFinite(dur)) return dur;
  if (!dur) return 0;
  const m = String(dur).match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const ref = decodeRef(link);
  if (!ref || !ref.id) {
    throw new Error("Invalid AniPM link reference");
  }

  const mergeSeasons = await getSetting<boolean>(
    providerContext,
    "mergeSeasons",
    true,
  );

  const lookupId =
    ref.source === "anilist"
      ? ref.anilistId || (ref.id > 1000000 ? ref.id - 1000000 : ref.id)
      : ref.id;

  const endpoint =
    ref.source === "anilist"
      ? `/api/anime/ani/${lookupId}`
      : `/api/anime/series/${lookupId}`;

  let detail: AniPmDetail;
  let baseUrl: string;
  try {
    const res = await fetchAniPmJson<AniPmDetail>(endpoint, providerContext);
    detail = res.data;
    baseUrl = res.baseUrl;
  } catch {
    const fbEndpoint =
      ref.source === "anilist"
        ? `/api/anime/series/${ref.id}`
        : `/api/anime/ani/${ref.anilistId || lookupId}`;
    const res = await fetchAniPmJson<AniPmDetail>(fbEndpoint, providerContext);
    detail = res.data;
    baseUrl = res.baseUrl;
  }

  const title = (detail.title || ref.title || "Untitled").trim();
  const anilistId = detail.anilistId
    ? parseInt(String(detail.anilistId), 10)
    : ref.anilistId || (detail.source === "anilist" ? detail.id : undefined);
  const malId = detail.malId
    ? parseInt(String(detail.malId), 10)
    : ref.malId;
  const source: "settlar" | "anilist" =
    detail.source === "anilist" ? "anilist" : "settlar";

  const image = normalizeUrl(detail.poster || detail.banner, baseUrl);
  const logo = normalizeUrl(detail.logo, baseUrl) || undefined;
  const synopsis = cleanSynopsis(detail.synopsis);
  const rating =
    detail.score && Number(detail.score) > 0
      ? Number(detail.score).toFixed(1)
      : undefined;

  const tagSet = new Set<string>(detail.genres || []);
  tagSet.add("Japanese (Sub)");
  if (detail.dubCount && Number(detail.dubCount) > 0) {
    tagSet.add("English (Dub)");
  }
  const tags = Array.from(tagSet);

  const epCount =
    detail.episodes?.length || Number(detail.episodeCount || 0) || 0;
  const isMovie =
    String(detail.type || "").toUpperCase() === "MOVIE" && epCount <= 1;

  const durMin = parseDurationMinutes(detail.duration);
  const durSec =
    detail.episodes?.[0]?.runtimeSeconds || (durMin > 0 ? durMin * 60 : 1440);

  const webUrl = detail.slug
    ? `${baseUrl}/anime/${detail.slug}`
    : `${baseUrl}/anime/${detail.id}`;

  const linkList: Link[] = [];

  if (isMovie) {
    const streamRef = encodeRef({
      id: detail.id,
      source,
      slug: detail.slug || undefined,
      anilistId,
      malId,
      title,
      ep: detail.episodes?.[0]?.number || 1,
      dur: durSec,
    });
    const audioLabel =
      detail.dubCount && Number(detail.dubCount) > 0
        ? "Sub & Dub (Japanese / English)"
        : "Japanese (Sub)";
    linkList.push({
      title: `Watch Movie • ${audioLabel}`,
      quality: "1080",
      directLinks: [
        {
          title,
          link: streamRef,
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
      episodesLink: string;
    }[] = [];
    const seenIds = new Set<number>([detail.id]);

    seasonEntries.push({
      id: detail.id,
      year: detail.year || 2000,
      title,
      episodesLink: encodeRef({
        id: detail.id,
        source,
        slug: detail.slug || undefined,
        anilistId,
        malId,
        title,
        dur: durSec,
      }),
    });

    if (mergeSeasons && Array.isArray(detail.relations)) {
      for (const rel of detail.relations) {
        if (!rel || !rel.id || seenIds.has(rel.id)) continue;
        if (rel.relation !== "PREQUEL" && rel.relation !== "SEQUEL") continue;
        if (String(rel.type || "").toUpperCase() !== "TV") continue;
        if (!rel.episodeCount || rel.episodeCount <= 0) continue;

        seenIds.add(rel.id);
        const relSource: "settlar" | "anilist" =
          rel.source === "anilist" ? "anilist" : "settlar";
        const relAnilist = rel.anilistId
          ? parseInt(String(rel.anilistId), 10)
          : undefined;
        const relMal = rel.malId ? parseInt(String(rel.malId), 10) : undefined;
        seasonEntries.push({
          id: rel.id,
          year: rel.year || 2000,
          title: (rel.title || `Related Season`).trim(),
          episodesLink: encodeRef({
            id: rel.id,
            source: relSource,
            anilistId: relAnilist,
            malId: relMal,
            title: (rel.title || title).trim(),
            dur: durSec,
          }),
        });
      }
    }

    seasonEntries.sort((a, b) => a.year - b.year || a.id - b.id);
    if (seasonEntries.length === 1) {
      linkList.push({
        title: `Season 1 (${epCount || "?"} Episodes)`,
        episodesLink: seasonEntries[0].episodesLink,
      });
    } else {
      seasonEntries.forEach((s, idx) => {
        linkList.push({
          title: `Season ${idx + 1}: ${s.title}`,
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
    logo,
    isAnime: true,
    imdbId: "",
    malId: malId ? String(malId) : undefined,
    anilistId: anilistId ? String(anilistId) : undefined,
    type: isMovie ? "movie" : "series",
    tags: tags.length > 0 ? tags : undefined,
    rating,
    webUrl,
    linkList,
  };
};
