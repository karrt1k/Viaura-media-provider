import { Info, Link, ProviderContext } from "../types";
import {
  cleanPostTitle,
  CollectedSourceLink,
  collectPageSourceLinks,
  encodeBundle,
  extractAudioHint,
  extractBaseSeriesTitle,
  extractSeasonSortInfo,
  getBaseUrl,
  getSetting,
  normalizeTitleKey,
  normalizeUrl,
  parseQualityAndSize,
  vegaFetchHtml,
  VegaQualityItem,
} from "./helpers";
import { searchVegaMovies } from "./posts";

interface SeasonEntry {
  seasonNum: number;
  partNum: number;
  label: string;
  episodesLink: string;
}

function extractInlineSeasonGroups(
  links: CollectedSourceLink[],
  imdbId: string,
  audioHint: string,
): { seasonNum: number; partNum: number; label: string; items: VegaQualityItem[] }[] {
  const groups = new Map<
    string,
    { seasonNum: number; partNum: number; label: string; items: VegaQualityItem[]; seenUrl: Set<string> }
  >();

  for (const item of links) {
    if (/\bbatch\b|\bzip\b/i.test(item.text)) continue;

    const candidates = [item.text, item.headingHint];
    let matchedText = "";
    for (const c of candidates) {
      if (
        /(?:\bSeason\s*\d+\b|\bS0*\d+\b)/i.test(c) &&
        !/Season\s*\d+\s*[-–&]\s*\d+|S0*\d+\s*[-–&]\s*S?0*\d+/i.test(c)
      ) {
        matchedText = c;
        break;
      }
    }
    if (!matchedText) continue;

    const sInfo = extractSeasonSortInfo(matchedText);
    const key = `${sInfo.seasonNum}:${sInfo.partNum}`;
    const parsed = parseQualityAndSize(`${item.headingHint} ${item.text}`);

    let bucket = groups.get(key);
    if (!bucket) {
      bucket = {
        seasonNum: sInfo.seasonNum,
        partNum: sInfo.partNum,
        label: sInfo.label,
        items: [],
        seenUrl: new Set<string>(),
      };
      groups.set(key, bucket);
    }
    if (bucket.seenUrl.has(item.url)) continue;
    bucket.seenUrl.add(item.url);

    bucket.items.push({
      quality: parsed.quality,
      qualityLabel: parsed.qualityLabel,
      size: parsed.size,
      wrapperUrl: item.url,
      imdbId: imdbId || undefined,
      audioHint: extractAudioHint(item.headingHint || item.text) || audioHint || undefined,
    });
  }

  return Array.from(groups.values())
    .map(({ seasonNum, partNum, label, items }) => ({ seasonNum, partNum, label, items }))
    .sort((a, b) => a.seasonNum - b.seasonNum || a.partNum - b.partNum);
}

function cleanMetaTitle(raw: string): string {
  return cleanPostTitle(raw)
    .replace(/\s*\|\s*(?:Full Movie|WEB Series|NF Series|HBO.*|AMZN.*|Anime Series).*$/i, "")
    .replace(/\s*\{[^}]*\}.*$/i, "")
    .replace(/\s*\b(?:Dual|Multi)[ -]?Audio\b.*$/i, "")
    .replace(/\s*\b(?:WEB-DL|WEBRip|BluRay|HDTC|HDCAM|480p|720p|1080p|2160p|4K)\b.*$/i, "")
    .trim() || cleanPostTitle(raw);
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
  const { cheerio } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const pageUrl = normalizeUrl(link, baseUrl);
  const mergeSeasons = await getSetting<boolean>(
    providerContext,
    "mergeSeasons",
    true,
  );

  const html = await vegaFetchHtml(pageUrl, providerContext, signal, `${baseUrl}/`, true);
  if (!html) {
    return {
      title: "VegaMovies Title",
      image: "",
      synopsis: "",
      imdbId: "",
      type: "movie",
      webUrl: pageUrl,
      linkList: [],
    };
  }

  const $ = cheerio.load(html);
  const rawTitle =
    $("h1.entry-title, h1").first().text() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text() ||
    "Untitled";
  const title = cleanPostTitle(rawTitle);
  const audioHint = extractAudioHint(title);

  const imdbM =
    html.match(/imdb\.com\/title\/(tt\d{5,12})/i) || html.match(/\b(tt\d{6,12})\b/);
  const imdbId = imdbM ? imdbM[1] : "";

  const image = normalizeUrl(
    $('meta[property="og:image"]').attr("content") ||
      $(".post-thumbnail img, img.blog-picture").first().attr("src") ||
      "",
    baseUrl,
  );

  const contentEl = $(".entry-content, .single-content").first();
  const bodyText = contentEl.text().replace(/\s+/g, " ").trim();
  const plotM =
    bodyText.match(/(?:Movie-SYNOPSIS\/PLOT|Series-SYNOPSIS\/PLOT|SYNOPSIS\/PLOT)\s*:?-?\s*([\s\S]{20,500}?)(?:\s*(?:✅|Download|Screenshots|IMDb)|$)/i) ||
    bodyText.match(/^([\s\S]{25,350}?)(?:\s*✅|\s*Download|$)/i);
  const synopsis = (
    plotM?.[1] ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const tags: string[] = [];
  const tagSet = new Set<string>();
  const addTag = (t: string) => {
    const clean = t.trim();
    if (
      clean &&
      clean.length <= 28 &&
      !/^(480p|720p|1080p|2160p|4k|featured|web-dl|full movie|web series|vegamovies)$/i.test(clean) &&
      !tagSet.has(clean.toLowerCase())
    ) {
      tagSet.add(clean.toLowerCase());
      tags.push(clean);
    }
  };
  const genreM = bodyText.match(/(?:Genres?|Genre)\s*:\s*([^\n.|]+)/i);
  if (genreM?.[1]) {
    for (const g of genreM[1].split(/[,/]/)) addTag(g);
  }
  const articleCls = $("article").first().attr("class") || "";
  for (const m of articleCls.matchAll(/\bcategory-([a-z0-9-]+)\b/g)) {
    const slug = m[1];
    if (/^\d+$|^480p$|^720p$|^1080p$|^2160p/.test(slug)) continue;
    addTag(slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
  }

  const sourceLinks = collectPageSourceLinks(cheerio, html);
  const isSeries =
    /\b(?:Season|S)\s*0*\d+\b|\bWEB\s*Series\b|\bS\d{1,2}E\d+\b/i.test(title) ||
    sourceLinks.some((l) => /\bSeason\s*\d+\b|\/E\b/i.test(`${l.text} ${l.headingHint}`));
  const isAnime = /\banime\b/i.test(`${title} ${tags.join(" ")}`);

  const linkList: Link[] = [];

  if (isSeries) {
    const seasonsMap = new Map<string, SeasonEntry>();
    const inlineGroups = extractInlineSeasonGroups(sourceLinks, imdbId, audioHint);

    if (inlineGroups.length > 0) {
      for (const g of inlineGroups) {
        seasonsMap.set(`inline:${g.seasonNum}:${g.partNum}`, {
          seasonNum: g.seasonNum,
          partNum: g.partNum,
          label: g.label,
          episodesLink: encodeBundle("vg_season", g.items),
        });
      }
    } else if (sourceLinks.length > 0) {
      const sInfo = extractSeasonSortInfo(title);
      const dedupedUrls = new Set<string>();
      const items: VegaQualityItem[] = [];
      for (const l of sourceLinks) {
        if (dedupedUrls.has(l.url)) continue;
        dedupedUrls.add(l.url);
        const parsed = parseQualityAndSize(`${l.headingHint} ${l.text}`);
        items.push({
          quality: parsed.quality,
          qualityLabel: parsed.qualityLabel,
          size: parsed.size,
          wrapperUrl: l.url,
          imdbId: imdbId || undefined,
          audioHint: extractAudioHint(l.headingHint || l.text) || audioHint || undefined,
        });
      }
      seasonsMap.set("inline:cur", {
        ...sInfo,
        episodesLink: encodeBundle("vg_season", items),
      });
    }

    if (mergeSeasons) {
      const baseTitle = extractBaseSeriesTitle(title);
      const baseKey = normalizeTitleKey(baseTitle);
      if (baseKey.length >= 2) {
        try {
          const candidates = await searchVegaMovies(
            baseTitle,
            1,
            baseUrl,
            providerContext,
            signal,
          );
          for (const doc of candidates) {
            if (!doc.link || !doc.title) continue;
            if (/\b(?:making of|full movie|hdcam|camrip)\b/i.test(doc.title)) continue;
            if (normalizeTitleKey(extractBaseSeriesTitle(doc.title)) !== baseKey) continue;
            if (!/\bSeason\s*\d+\b|\bS\d{1,2}\b|\bComplete\b/i.test(doc.title)) continue;

            const normPath = doc.link.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "") || "/";
            const curPath = pageUrl.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "") || "/";
            if (normPath === curPath) continue;

            const sInfo = extractSeasonSortInfo(doc.title);
            const hasSameSingle = Array.from(seasonsMap.values()).some(
              (s) => s.seasonNum === sInfo.seasonNum && s.partNum === sInfo.partNum && !/[-–&]/.test(s.label),
            );
            if (!seasonsMap.has(normPath) && !hasSameSingle) {
              seasonsMap.set(normPath, {
                ...sInfo,
                episodesLink: doc.link,
              });
            }
          }
        } catch {
          // keep current post seasons
        }
      }
    }

    const allSeasons = Array.from(seasonsMap.values());
    const singleNums = new Set(
      allSeasons.filter((s) => !/[-–&]/.test(s.label)).map((s) => s.seasonNum),
    );
    const deduped = allSeasons.filter((s) => {
      const m = s.label.match(/Season\s*(\d+)\s*[-–&]\s*(\d+)/i);
      if (m) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        if (singleNums.has(a) || singleNums.has(b)) return false;
      }
      return true;
    });
    deduped.sort((a, b) => a.seasonNum - b.seasonNum || a.partNum - b.partNum);

    const counts = new Map<string, number>();
    for (const s of deduped) {
      const c = (counts.get(s.label) || 0) + 1;
      counts.set(s.label, c);
      linkList.push({
        title: c > 1 ? `${s.label} (${c})` : s.label,
        episodesLink: s.episodesLink,
      });
    }
  } else {
    const qualities: VegaQualityItem[] = [];
    const seenUrls = new Set<string>();
    for (const l of sourceLinks) {
      if (seenUrls.has(l.url) || /\bbatch\b|\bzip\b/i.test(l.text)) continue;
      seenUrls.add(l.url);
      const parsed = parseQualityAndSize(`${l.headingHint} ${l.text}`);
      qualities.push({
        quality: parsed.quality,
        qualityLabel: parsed.qualityLabel,
        size: parsed.size,
        wrapperUrl: l.url,
        imdbId: imdbId || undefined,
        audioHint: extractAudioHint(l.headingHint || l.text) || audioHint || undefined,
      });
    }

    if (qualities.length > 0) {
      const summary = qualities
        .map((q) => (q.size ? `${q.quality}p (${q.size})` : `${q.quality}p`))
        .slice(0, 5)
        .join(" | ");
      linkList.push({
        title: `All Qualities (${summary})`,
        quality: qualities[qualities.length - 1]?.quality || "1080",
        directLinks: [
          {
            title,
            link: encodeBundle("vg_mv", qualities),
            type: "movie",
            image,
          },
        ],
      });
    }
  }

  return {
    title: isSeries && mergeSeasons ? extractBaseSeriesTitle(title) : cleanMetaTitle(title),
    image,
    poster: image,
    synopsis,
    isAnime: isAnime || undefined,
    imdbId,
    type: isSeries ? "series" : "movie",
    tags: tags.slice(0, 8).length > 0 ? tags.slice(0, 8) : undefined,
    webUrl: pageUrl,
    linkList,
  };
};
