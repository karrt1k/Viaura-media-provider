import { Info, Link, ProviderContext } from "../types";
import {
  cleanPostTitle,
  CollectedSourceLink,
  collectPageSourceLinks,
  encodeBundle,
  extractBaseSeriesTitle,
  extractSeasonSortInfo,
  getBaseUrl,
  getSetting,
  normalizeTitleKey,
  normalizeUrl,
  parseQualityAndSize,
  QualityArchiveLink,
} from "./helpers";
import { searchMovieNation } from "./posts";

interface SeasonEntry {
  seasonNum: number;
  partNum: number;
  label: string;
  episodesLink: string;
}

interface ArchiveItem {
  quality: string;
  qualityLabel: string;
  size: string;
  archiveUrl: string;
}

function extractInlineSeasonGroups(
  links: CollectedSourceLink[],
): { seasonNum: number; partNum: number; label: string; archives: ArchiveItem[] }[] {
  const groups = new Map<
    string,
    { seasonNum: number; partNum: number; label: string; archives: ArchiveItem[] }
  >();

  for (const item of links) {
    if (/\bzip\b/i.test(item.text)) continue;

    // Look for an explicit single-season marker in headingHint or button label (e.g. "Season 2", "S01")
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
    const parsed = parseQualityAndSize(item.text);

    let bucket = groups.get(key);
    if (!bucket) {
      bucket = {
        seasonNum: sInfo.seasonNum,
        partNum: sInfo.partNum,
        label: sInfo.label,
        archives: [],
      };
      groups.set(key, bucket);
    }
    bucket.archives.push({
      quality: parsed.quality,
      qualityLabel: parsed.qualityLabel,
      size: parsed.size,
      archiveUrl: item.url,
    });
  }

  return Array.from(groups.values()).sort(
    (a, b) => a.seasonNum - b.seasonNum || a.partNum - b.partNum,
  );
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
  const mergeSeasons = await getSetting<boolean>(
    providerContext,
    "mergeSeasons",
    true,
  );

  const res = await axios.get<string>(pageUrl, {
    headers: { ...commonHeaders, Referer: `${baseUrl}/` },
  });
  const html = res.data;
  const $ = cheerio.load(html);

  const rawTitle =
    $("h1.post-title").first().text() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text() ||
    "Untitled";
  const title = cleanPostTitle(rawTitle);

  const imdbMatch =
    html.match(/window\.DLE_IMDB_ID\s*=\s*['"](tt\d{5,12})['"]/i) ||
    html.match(/imdb\.com\/title\/(tt\d+)/i);
  const imdbId = imdbMatch ? imdbMatch[1] : "";

  const image = normalizeUrl(
    $('meta[property="og:image"]').attr("content") ||
      $("main.page-body img").first().attr("data-src") ||
      $("main.page-body img").first().attr("src"),
    baseUrl,
  );

  const bodyText = $("main.page-body").text().replace(/\s+/g, " ").trim();
  const plotMatch = bodyText.match(
    /(?:PLOT|synopsis\/PLOT)\s*:?-?\s*([\s\S]{25,450}?)(?:\s*(?:SCREENSHOTS|Download|Click On)|$)/i,
  );
  const synopsis = (
    plotMatch?.[1] ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const tags: string[] = [];
  const tagSet = new Set<string>();
  $(".post-categories a, .post-categories .category-tag").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (
      t &&
      !/^(480p|720p|1080p|2160p|4k|featured|web-dl)$/i.test(t) &&
      !tagSet.has(t)
    ) {
      tagSet.add(t);
      tags.push(t);
    }
  });

  const sourceLinks = collectPageSourceLinks(cheerio, html);

  const hasEpisodes = sourceLinks.some(
    (l) =>
      /\/(episodes|archives)\//i.test(l.url) ||
      /episode|complete\s+series/i.test(l.text),
  );
  const hasSeasonInTitle = /\b(?:Season|S)\s*0*\d+\b/i.test(title);
  const looksLikeFullMovie = /\bfull\s+movie\b/i.test(title);
  const isSeries = hasEpisodes || (hasSeasonInTitle && !looksLikeFullMovie);

  const linkList: Link[] = [];

  if (isSeries) {
    const seasonsMap = new Map<string, SeasonEntry>();
    const inlineGroups = extractInlineSeasonGroups(sourceLinks);

    if (inlineGroups.length > 0) {
      for (const g of inlineGroups) {
        seasonsMap.set(`inline:${g.seasonNum}:${g.partNum}`, {
          seasonNum: g.seasonNum,
          partNum: g.partNum,
          label: g.label,
          episodesLink: encodeBundle("season_bundle", g.archives),
        });
      }
    } else {
      const curInfo = extractSeasonSortInfo(title);
      const curPath =
        pageUrl.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "") || "/";
      seasonsMap.set(curPath, {
        ...curInfo,
        episodesLink: pageUrl,
      });
    }

    if (mergeSeasons) {
      const baseTitle = extractBaseSeriesTitle(title);
      const baseKey = normalizeTitleKey(baseTitle);
      if (baseKey.length >= 2) {
        try {
          const candidates = await searchMovieNation(
            baseTitle,
            1,
            baseUrl,
            providerContext,
          );
          for (const doc of candidates) {
            if (!doc.link || !doc.title) continue;
            if (/\b(?:making of|full movie|hdcam|hdtc|camrip)\b/i.test(doc.title)) {
              continue;
            }
            const docBaseKey = normalizeTitleKey(
              extractBaseSeriesTitle(doc.title),
            );
            if (docBaseKey !== baseKey) continue;
            if (!/\bSeason\s*\d+\b|\bS\d{1,2}\b|\bComplete\b/i.test(doc.title)) {
              continue;
            }

            const normPath =
              doc.link.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "") ||
              "/";
            const curPath =
              pageUrl.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "") ||
              "/";
            if (normPath === curPath) continue;

            const sRange = doc.title.match(/\bSeason\s*(\d+)\s*[-–&]\s*(\d+)\b/i);
            if (sRange) {
              const startS = parseInt(sRange[1], 10);
              const endS = parseInt(sRange[2], 10);
              if (seasonsMap.has(`inline:${startS}:0`) || seasonsMap.has(`inline:${endS}:0`)) {
                continue;
              }
            }

            const sInfo = extractSeasonSortInfo(doc.title);
            const hasSameSingleSeason = Array.from(seasonsMap.values()).some(
              (existing) =>
                existing.seasonNum === sInfo.seasonNum &&
                existing.partNum === sInfo.partNum &&
                !/[-–&]/.test(existing.label),
            );
            if (!seasonsMap.has(normPath) && !hasSameSingleSeason) {
              seasonsMap.set(normPath, {
                ...sInfo,
                episodesLink: doc.link,
              });
            }
          }
        } catch {
          // Keep current post seasons if search fails
        }
      }
    }

    const allSeasons = Array.from(seasonsMap.values());
    const singleSeasonNums = new Set(
      allSeasons.filter((s) => !/[-–&]/.test(s.label)).map((s) => s.seasonNum),
    );
    const dedupedSeasons = allSeasons.filter((s) => {
      const m = s.label.match(/Season\s*(\d+)\s*[-–&]\s*(\d+)/i);
      if (m) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        if (singleSeasonNums.has(a) || singleSeasonNums.has(b)) return false;
      }
      return true;
    });

    const sortedSeasons = dedupedSeasons.sort(
      (a, b) => a.seasonNum - b.seasonNum || a.partNum - b.partNum,
    );

    const labelCounts = new Map<string, number>();
    for (const s of sortedSeasons) {
      const count = (labelCounts.get(s.label) || 0) + 1;
      labelCounts.set(s.label, count);
      linkList.push({
        title: count > 1 ? `${s.label} (${count})` : s.label,
        episodesLink: s.episodesLink,
      });
    }
  } else {
    const qualities: QualityArchiveLink[] = sourceLinks
      .filter((l) => !/\bzip\b/i.test(l.text))
      .map((l) => {
        const parsed = parseQualityAndSize(l.text);
        return {
          quality: parsed.quality,
          qualityLabel: parsed.qualityLabel,
          size: parsed.size,
          archiveUrl: l.url,
          imdbId: imdbId || undefined,
        };
      });

    if (qualities.length > 0) {
      const summary = qualities
        .map((q) => (q.size ? `${q.quality}p (${q.size})` : `${q.quality}p`))
        .slice(0, 4)
        .join(" | ");
      linkList.push({
        title: summary
          ? `All Qualities (${summary})`
          : "Watch / Download Movie",
        quality: qualities[qualities.length - 1]?.quality || "1080",
        directLinks: [
          {
            title,
            link: encodeBundle("mv_bundle", qualities),
            type: "movie",
            image,
          },
        ],
      });
    }
  }

  return {
    title: isSeries && mergeSeasons ? extractBaseSeriesTitle(title) : title,
    synopsis,
    image,
    poster: image,
    imdbId,
    type: isSeries ? "series" : "movie",
    tags: tags.length > 0 ? tags : undefined,
    webUrl: pageUrl,
    linkList,
  };
};
