import { Info, Link, ProviderContext } from "../types";
import {
  cleanHtml,
  decodeRef,
  encodeRef,
  getPrimaryBase,
  getSetting,
  parseDurationMin,
  pickCover,
  pickTitle,
  ReanimeAnimeItem,
  reanimeFetchJson,
} from "./helpers";

export const getMeta = async function ({
  link,
  provider,
  signal,
  providerContext,
}: {
  link: string;
  provider: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Info> {
  void provider;
  const ref = decodeRef(link);
  const slug = ref?.slug || "";
  if (!slug) {
    return {
      title: "Anime",
      image: "",
      synopsis: "",
      isAnime: true,
      imdbId: "",
      type: "series",
      linkList: [],
    };
  }

  const mergeSeasons = await getSetting<boolean>(
    providerContext,
    "mergeSeasons",
    true,
  );

  const animeRes = await reanimeFetchJson<ReanimeAnimeItem>(
    `/api/v1/anime/${encodeURIComponent(slug)}`,
    providerContext,
    signal,
    8000,
  );
  const a = animeRes?.data;
  const baseUrl = animeRes?.base || (await getPrimaryBase(providerContext));

  if (!a || !a.anime_id) {
    return {
      title: ref?.title || slug,
      image: "",
      synopsis: "",
      isAnime: true,
      imdbId: "",
      malId: ref?.malId ? String(ref.malId) : undefined,
      anilistId: ref?.id ? String(ref.id) : undefined,
      type: "series",
      linkList: [],
      webUrl: `${baseUrl}/anime/${encodeURIComponent(slug)}`,
    };
  }

  const title = pickTitle(a.title, slug);
  const poster = pickCover(a.cover_image);
  const backdrop = a.banner_image || poster;
  const anilistId = Number(a.anilist_id || ref?.id || 0);
  const malId = Number(a.mal_id || ref?.malId || 0);
  const durMin = parseDurationMin(a.duration);
  const durSec = durMin * 60;
  const totalEps = Number(a.episodes_total || a.episodes || 0);
  const subCount = Number(a.subbed || 0);
  const dubCount = Number(a.dubbed || 0);
  const hasSub = subCount > 0 || dubCount === 0;
  const hasDub = dubCount > 0;
  const isMovie =
    String(a.format || "").toUpperCase() === "MOVIE" && totalEps <= 1;

  const synopsisParts: string[] = [];
  if (a.description) synopsisParts.push(cleanHtml(a.description));
  const metaLine: string[] = [];
  if (a.format) metaLine.push(`Format: ${a.format}`);
  if (a.status) metaLine.push(`Status: ${a.status}`);
  if (a.season_year) metaLine.push(`Year: ${a.season_year}`);
  if (subCount > 0 || dubCount > 0) {
    metaLine.push(
      `Audio: Japanese Sub${hasDub ? " + English Dub" : ""} (No Hindi)`,
    );
  }
  const studios = (a.studios || [])
    .map((s) => s?.name)
    .filter((n): n is string => Boolean(n))
    .slice(0, 3);
  if (studios.length > 0) metaLine.push(`Studio: ${studios.join(", ")}`);
  if (metaLine.length > 0) synopsisParts.push(metaLine.join(" • "));

  const castList = (a.characters || [])
    .map((ch) => {
      const charName = ch?.name?.full || ch?.name?.native || "";
      const va = ch?.voice_actors?.[0]?.name?.full || "";
      return va && charName ? `${charName} (${va})` : charName;
    })
    .filter(Boolean)
    .slice(0, 12);

  const linkList: Link[] = [];
  if (isMovie) {
    linkList.push({
      title: `Watch Movie • ${hasDub ? "Sub & Dub" : "Japanese Sub"}`,
      quality: "1080p",
      directLinks: [
        {
          title: `${title} • Movie`,
          link: encodeRef({
            slug: a.anime_id,
            id: anilistId,
            malId,
            ep: 1,
            dur: durSec,
            title,
            hasSub,
            hasDub,
          }),
          type: "movie",
          image: poster,
        },
      ],
    });
  } else {
    const seasonEntries: {
      slug: string;
      title: string;
      year: number;
      isCurrent: boolean;
      eps: number;
    }[] = [
      {
        slug: a.anime_id,
        title,
        year: Number(a.season_year || 9999),
        isCurrent: true,
        eps: totalEps || subCount || 0,
      },
    ];

    if (mergeSeasons && Array.isArray(a.relations)) {
      const seenSlugs = new Set<string>([a.anime_id]);
      for (const rel of a.relations) {
        const relType = String(rel?.relation_type || "").toUpperCase();
        const relFmt = String(rel?.format || "").toUpperCase();
        if (
          !rel?.anime_id ||
          seenSlugs.has(rel.anime_id) ||
          (relType !== "PREQUEL" && relType !== "SEQUEL") ||
          (relFmt !== "TV" && relFmt !== "TV_SHORT" && relFmt !== "ONA")
        ) {
          continue;
        }
        seenSlugs.add(rel.anime_id);
        seasonEntries.push({
          slug: rel.anime_id,
          title: pickTitle(rel.title, rel.anime_id),
          year: Number(rel.season_year || 9999),
          isCurrent: false,
          eps: 0,
        });
      }
      seasonEntries.sort((x, y) => x.year - y.year);
    }

    seasonEntries.forEach((s, idx) => {
      const epTag = s.eps > 0 ? ` (${s.eps} Eps)` : "";
      const prefix = seasonEntries.length > 1 ? `Season ${idx + 1}: ` : "Episodes: ";
      linkList.push({
        title: `${prefix}${s.title}${epTag}`,
        quality: "1080p",
        episodesLink: encodeRef({
          slug: s.slug,
          id: s.isCurrent ? anilistId : 0,
          malId: s.isCurrent ? malId : 0,
          dur: durSec,
          title: s.title,
          hasSub,
          hasDub,
        }),
      });
    });
  }

  return {
    title,
    image: backdrop || poster,
    poster,
    synopsis: synopsisParts.join("\n\n"),
    isAnime: true,
    imdbId: a.imdb_id || "",
    tmdbId: a.themoviedb_id ? String(a.themoviedb_id) : undefined,
    malId: malId > 0 ? String(malId) : undefined,
    anilistId: anilistId > 0 ? String(anilistId) : undefined,
    type: isMovie ? "movie" : "series",
    tags: Array.isArray(a.genres) ? a.genres : undefined,
    cast: castList.length > 0 ? castList : undefined,
    rating: a.average_score
      ? `${(a.average_score / 10).toFixed(1)}/10`
      : undefined,
    linkList,
    webUrl: `${baseUrl}/anime/${encodeURIComponent(a.anime_id)}`,
  };
};
