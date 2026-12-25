import { Info, Link, ProviderContext } from "../types";
import {
  AlphaEpGroupRef,
  AlphaPostRef,
  AlphaQualityRoute,
  AlphaStreamRef,
  alphaFetchHtml,
  cleanText,
  decodeRef,
  encodeRef,
  extractAnimeId,
  lookupMalIdByTitle,
  normalizeUrl,
  qualityDisplay,
  shortQualityFromLabel,
} from "./helpers";

interface JsonLdAnime {
  "@type"?: string;
  name?: string;
  description?: string;
  datePublished?: string;
  image?: string;
  genre?: string[];
  inLanguage?: string;
}

export function parseAnimeMetaHtml(
  html: string,
  animeId: string,
  baseUrl: string,
  cheerio: ProviderContext["cheerio"],
  refHint?: AlphaPostRef | null,
): {
  title: string;
  image: string;
  poster: string;
  synopsis: string;
  tags: string[];
  imdbId: string;
  isMovie: boolean;
  seasonGroups: {
    season: string;
    label: string;
    qualities: AlphaQualityRoute[];
  }[];
} {
  const $ = cheerio.load(html);

  let ld: JsonLdAnime | null = null;
  $("script[type='application/ld+json']").each((_, el) => {
    if (ld) return;
    try {
      const parsed = JSON.parse($(el).text()) as JsonLdAnime;
      if (parsed && (parsed["@type"] === "TVSeries" || parsed["@type"] === "Movie" || parsed.name)) {
        ld = parsed;
      }
    } catch {
      // ignore invalid JSON-LD blocks
    }
  });
  const ldData = ld as JsonLdAnime | null;

  const title =
    cleanText($("h1.detail-title").text()) ||
    cleanText(ldData?.name) ||
    cleanText(refHint?.title) ||
    animeId;

  const backdrop = normalizeUrl(
    $(".detail-backdrop img").attr("src") || ldData?.image || "",
    baseUrl,
  );
  const poster = normalizeUrl(refHint?.poster || backdrop, baseUrl);

  const tags: string[] = [];
  const seenTag = new Set<string>();
  $(".detail-genres li").each((_, el) => {
    const t = cleanText($(el).text());
    if (t && !seenTag.has(t.toLowerCase())) {
      seenTag.add(t.toLowerCase());
      tags.push(t);
    }
  });
  if (tags.length === 0 && Array.isArray(ldData?.genre)) {
    for (const g of ldData.genre) {
      const t = cleanText(g);
      if (t && !seenTag.has(t.toLowerCase())) {
        seenTag.add(t.toLowerCase());
        tags.push(t);
      }
    }
  }

  const rawSyn =
    cleanText($("#detail-synopsis-text").text()) ||
    cleanText(ldData?.description) ||
    "";

  const imdbM = html.match(/\btt\d{6,12}\b/);
  const imdbId = imdbM ? imdbM[0] : "";

  const seasonLabelMap = new Map<string, string>();
  $(".season-option").each((_, el) => {
    const ds = $(el).attr("data-season")?.trim() || "";
    const txt = cleanText($(el).text());
    if (ds && txt) seasonLabelMap.set(ds, txt);
  });

  const seasonGroups: {
    season: string;
    label: string;
    qualities: AlphaQualityRoute[];
  }[] = [];

  $(".episode-container[id^='season-']").each((_, container) => {
    const cid = $(container).attr("id") || "";
    const season = cid.replace(/^season-/, "").trim();
    if (!season) return;

    const qualities: AlphaQualityRoute[] = [];
    const seenQ = new Set<string>();
    $(container)
      .find("a.episode-card[href*='/episodes/']")
      .each((__, card) => {
        const href = $(card).attr("href") || "";
        const label = cleanText($(card).text());
        const shortQ = shortQualityFromLabel(label || href);
        if (!href || seenQ.has(shortQ)) return;
        seenQ.add(shortQ);
        qualities.push({
          label: label || qualityDisplay(shortQ),
          shortQ,
          episodesPath: href,
        });
      });

    if (qualities.length === 0) return;
    // Sort highest quality first
    qualities.sort(
      (a, b) => (parseInt(b.shortQ, 10) || 0) - (parseInt(a.shortQ, 10) || 0),
    );
    const label =
      seasonLabelMap.get(season) ||
      (/movie/i.test(season) ? "Movie" : `Season ${season}`);
    seasonGroups.push({ season, label, qualities });
  });

  // Sort numeric seasons ascending cleanly
  seasonGroups.sort((a, b) => {
    const na = parseInt(a.season, 10);
    const nb = parseInt(b.season, 10);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.season.localeCompare(b.season);
  });

  const isMovie =
    seasonGroups.length === 1 &&
    (seasonGroups[0].season.toLowerCase() === "movie" ||
      String(ldData?.["@type"] || "").toLowerCase() === "movie");

  const metaFooter: string[] = [];
  if (ldData?.datePublished) metaFooter.push(`Year: ${ldData.datePublished}`);
  metaFooter.push(
    "Format: AV1 10-bit MKV • Audio: Japanese (Sub) / Dual Audio (JP + EN) • No Hindi audio",
  );
  const synopsis = [rawSyn, metaFooter.join(" | ")].filter(Boolean).join("\n\n");

  return {
    title,
    image: backdrop || poster,
    poster: poster || backdrop,
    synopsis,
    tags,
    imdbId,
    isMovie,
    seasonGroups,
  };
}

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
  const ref = decodeRef<AlphaPostRef>("alpha_post", link);
  const animeId = ref?.id || extractAnimeId(link) || link.trim();
  if (!animeId) {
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

  const pageUrl = `/anime/${encodeURIComponent(animeId)}`;
  const [pageRes, malId] = await Promise.all([
    alphaFetchHtml(pageUrl, providerContext, signal, { allowWebView: true }),
    ref?.title
      ? lookupMalIdByTitle(ref.title, providerContext, signal)
      : Promise.resolve(0),
  ]);

  if (!pageRes.html) {
    return {
      title: ref?.title || animeId,
      image: ref?.poster || "",
      poster: ref?.poster || "",
      synopsis: "Complete verification in WebView to load AnimeAlpha title details.",
      isAnime: true,
      imdbId: "",
      malId: malId > 0 ? String(malId) : undefined,
      type: "series",
      linkList: [],
      webUrl: `${pageRes.baseUrl}${pageUrl}`,
    };
  }

  const parsed = parseAnimeMetaHtml(
    pageRes.html,
    animeId,
    pageRes.baseUrl,
    providerContext.cheerio,
    ref,
  );
  const finalMalId =
    malId > 0
      ? malId
      : await lookupMalIdByTitle(parsed.title, providerContext, signal);

  const linkList: Link[] = [];

  if (parsed.isMovie && parsed.seasonGroups.length === 1) {
    const mov = parsed.seasonGroups[0];
    const qTags = mov.qualities.map((q) => qualityDisplay(q.shortQ)).join(" | ");
    const topQ = mov.qualities[0] ? qualityDisplay(mov.qualities[0].shortQ) : "1080p";
    linkList.push({
      title: `Movie • All Qualities (${qTags})`,
      quality: topQ,
      directLinks: [
        {
          title: `${parsed.title} • ${qTags}`,
          link: encodeRef<AlphaStreamRef>("alpha_stream", {
            id: animeId,
            season: mov.season,
            ep: 1,
            title: parsed.title,
            malId: finalMalId || undefined,
            qualities: [],
            episodesFallback: mov.qualities,
          }),
          type: "movie",
          image: parsed.image,
        },
      ],
    });
  } else {
    for (const s of parsed.seasonGroups) {
      const qTags = s.qualities.map((q) => qualityDisplay(q.shortQ)).join(" | ");
      const topQ = s.qualities[0] ? qualityDisplay(s.qualities[0].shortQ) : "1080p";
      linkList.push({
        title: `${s.label} • AV1 MKV (${qTags})`,
        quality: topQ,
        episodesLink: encodeRef<AlphaEpGroupRef>("alpha_eps", {
          id: animeId,
          season: s.season,
          title: parsed.title,
          poster: parsed.poster,
          malId: finalMalId || undefined,
          qualities: s.qualities,
        }),
      });
    }
  }

  return {
    title: parsed.title,
    image: parsed.image,
    poster: parsed.poster,
    synopsis: parsed.synopsis,
    isAnime: true,
    imdbId: parsed.imdbId,
    malId: finalMalId > 0 ? String(finalMalId) : undefined,
    type: parsed.isMovie ? "movie" : "series",
    tags: parsed.tags.length > 0 ? parsed.tags : undefined,
    linkList,
    webUrl: `${pageRes.baseUrl}${pageUrl}`,
  };
};
