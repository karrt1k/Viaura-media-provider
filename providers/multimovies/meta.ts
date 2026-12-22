import { Info, Link, ProviderContext } from "../types";
import {
  cleanTitle,
  encodeBundle,
  getBaseUrl,
  normalizeLangName,
  normalizeUrl,
} from "./helpers";

interface JsonLdNode {
  "@type"?: string;
  name?: string;
  description?: string;
  image?: string | { url?: string };
  genre?: string[] | string;
  inLanguage?: string[] | string;
  duration?: string;
  actor?: { name?: string }[];
  aggregateRating?: { ratingValue?: number | string };
}

function parseIsoDurationSec(iso: string | undefined): number {
  if (!iso) return 0;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!m) return 0;
  const h = parseInt(m[1] || "0", 10);
  const mins = parseInt(m[2] || "0", 10);
  const s = parseInt(m[3] || "0", 10);
  return h * 3600 + mins * 60 + s;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const pageUrl = normalizeUrl(link, baseUrl);

  const res = await axios.get<string>(pageUrl, {
    headers: { ...commonHeaders, Referer: `${baseUrl}/` },
  });
  const html = String(res.data || "");
  const $ = cheerio.load(html);

  let primaryLd: JsonLdNode | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (primaryLd) return;
    try {
      const parsed = JSON.parse($(el).text()) as JsonLdNode;
      if (parsed["@type"] === "Movie" || parsed["@type"] === "TVSeries") {
        primaryLd = parsed;
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  });

  const ld = primaryLd as JsonLdNode | null;
  const rawTitle =
    ld?.name ||
    $("h1.cinejoy-detail-title").first().text() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text() ||
    "Untitled";
  const title = cleanTitle(rawTitle);

  const ldImage =
    typeof ld?.image === "string" ? ld.image : ld?.image?.url || "";
  const image = normalizeUrl(
    ldImage ||
      $('meta[property="og:image"]').attr("content") ||
      $(".poster-art img").first().attr("src"),
    baseUrl,
  );

  const synopsis = (
    ld?.description ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const servers: { name: string; url: string }[] = [];
  $("#playerServerGrid button.server-chip[data-url]").each((_, el) => {
    const btn = $(el);
    const sUrl = (btn.attr("data-url") || "").trim();
    const sName = btn.find(".server-name").text().replace(/\s+/g, " ").trim();
    if (sUrl) {
      servers.push({ name: sName || `Server ${servers.length + 1}`, url: sUrl });
    }
  });

  let imdbId = "";
  let tmdbId = "";
  for (const srv of servers) {
    if (!imdbId) {
      const im = srv.url.match(/\b(tt\d{5,12})\b/);
      if (im) imdbId = im[1];
    }
    if (!tmdbId) {
      const tm =
        srv.url.match(/\/embed\/tmdb\/(?:movie|tv)\?id=(\d+)/i) ||
        srv.url.match(/\/tmdb-(?:tv|movie)-(\d+)\b/i) ||
        srv.url.match(/\/(?:movie|tv)\/(\d+)(?:[/?]|$)/i);
      if (tm) tmdbId = tm[1];
    }
  }
  if (!imdbId) {
    const hm = html.match(/\b(tt\d{5,12})\b/);
    if (hm) imdbId = hm[1];
  }
  if (!tmdbId) {
    const tm =
      html.match(/\/embed\/tmdb\/(?:movie|tv)\?id=(\d+)/i) ||
      html.match(/\/tmdb-(?:tv|movie)-(\d+)\b/i);
    if (tm) tmdbId = tm[1];
  }

  let durationSec = parseIsoDurationSec(ld?.duration);
  if (!durationSec) {
    const rtMatch = $(".cinejoy-spec-box, .cinejoy-meta-pill")
      .text()
      .match(/\b(\d{2,3})\s*min\b/i);
    if (rtMatch) {
      durationSec = parseInt(rtMatch[1], 10) * 60;
    }
  }

  const tagSet = new Set<string>();
  const genresList = Array.isArray(ld?.genre)
    ? ld.genre
    : ld?.genre
      ? [ld.genre]
      : [];
  for (const g of genresList) {
    const cleanG = String(g).trim();
    if (cleanG) tagSet.add(cleanG);
  }
  const langsList = Array.isArray(ld?.inLanguage)
    ? ld.inLanguage
    : ld?.inLanguage
      ? [ld.inLanguage]
      : [];
  for (const lang of langsList) {
    const norm = normalizeLangName(String(lang));
    if (norm) tagSet.add(norm);
  }
  const tags = Array.from(tagSet);

  const castSet = new Set<string>();
  if (Array.isArray(ld?.actor)) {
    for (const a of ld.actor) {
      if (a?.name) castSet.add(a.name.trim());
    }
  }
  if (castSet.size === 0) {
    $(".cinejoy-cast-name").each((_, el) => {
      const n = $(el).text().replace(/\s+/g, " ").trim();
      if (n) castSet.add(n);
    });
  }
  const cast = Array.from(castSet).slice(0, 12);

  const rawRating = ld?.aggregateRating?.ratingValue;
  const parsedRating =
    rawRating !== undefined ? parseFloat(String(rawRating)) : NaN;
  const rating =
    Number.isFinite(parsedRating) && parsedRating > 0
      ? parsedRating.toFixed(1)
      : undefined;

  const isAnime =
    tags.some((t) => /anime/i.test(t)) || /\/anime/i.test(pageUrl);

  const seasonOptions = $("select.cinejoy-season-select option");
  const hasEpisodeCards = $(".cinejoy-ep-card").length > 0;
  const isSeries =
    ld?.["@type"] === "TVSeries" ||
    /\/series\//i.test(pageUrl) ||
    seasonOptions.length > 0 ||
    hasEpisodeCards;

  const linkList: Link[] = [];

  if (isSeries) {
    const baseSeriesUrl = pageUrl.split("?")[0];
    if (seasonOptions.length > 0) {
      const seenSeasons = new Set<number>();
      const entries: { num: number; label: string; episodesLink: string }[] = [];
      seasonOptions.each((_, el) => {
        const val = ($(el).attr("value") || "").trim();
        const num = parseInt(val, 10);
        if (!Number.isFinite(num) || seenSeasons.has(num)) return;
        seenSeasons.add(num);
        const optText = $(el).text().replace(/\s+/g, " ").trim();
        const epCountM = optText.match(/(\d+)\s*episodes?/i);
        const label = epCountM
          ? `Season ${num} (${epCountM[1]} Episodes)`
          : `Season ${num}`;
        entries.push({
          num,
          label,
          episodesLink: `${baseSeriesUrl}?season=${num}`,
        });
      });
      entries.sort((a, b) => a.num - b.num);
      for (const e of entries) {
        linkList.push({ title: e.label, episodesLink: e.episodesLink });
      }
    } else {
      linkList.push({ title: "Season 1", episodesLink: baseSeriesUrl });
    }
  } else {
    const bundle = encodeBundle({
      pageUrl,
      title,
      imdbId: imdbId || undefined,
      tmdbId: tmdbId || undefined,
      durationSec: durationSec || undefined,
      servers,
    });
    linkList.push({
      title: "Watch / Download (Multi-Audio HD)",
      quality: "1080",
      directLinks: [
        {
          title,
          link: bundle,
          type: "movie",
          image,
        },
      ],
    });
  }

  return {
    title,
    synopsis,
    image,
    poster: image,
    isAnime: isAnime || undefined,
    imdbId,
    tmdbId: tmdbId || undefined,
    type: isSeries ? "series" : "movie",
    tags: tags.length > 0 ? tags : undefined,
    cast: cast.length > 0 ? cast : undefined,
    rating,
    webUrl: pageUrl,
    linkList,
  };
};
