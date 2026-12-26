import { EpisodeLink, ProviderContext } from "../types";
import {
  collectPageSourceLinks,
  decodeBundle,
  encodeBundle,
  getBaseUrl,
  isMoviesModArchiveHref,
  modFetchHtml,
  ModQualityArchive,
  normalizeUrl,
  parseQualityAndSize,
} from "./helpers";

interface EpisodeBucket {
  epNum: number;
  sources: ModQualityArchive[];
}

function addEpSource(
  map: Map<number, EpisodeBucket>,
  epNum: number,
  src: ModQualityArchive,
): void {
  let bucket = map.get(epNum);
  if (!bucket) {
    bucket = { epNum, sources: [] };
    map.set(epNum, bucket);
  }
  const key = src.epUrl || src.archiveUrl;
  if (!bucket.sources.some((s) => (s.epUrl || s.archiveUrl) === key)) {
    bucket.sources.push(src);
  }
}

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);

  let qualityArchives = decodeBundle<ModQualityArchive[]>(url, "mm_season") || [];
  let refererUrl = `${baseUrl}/`;

  if (qualityArchives.length === 0) {
    const seasonUrl = normalizeUrl(url, baseUrl);
    refererUrl = seasonUrl;
    const html = await modFetchHtml(seasonUrl, providerContext, undefined, `${baseUrl}/`);
    if (html) {
      const links = collectPageSourceLinks(cheerio, html);
      for (const l of links) {
        if (/\bbatch\b|\bzip\b/i.test(l.text)) continue;
        const parsed = parseQualityAndSize(l.text);
        qualityArchives.push({
          quality: parsed.quality,
          qualityLabel: parsed.qualityLabel,
          size: parsed.size,
          archiveUrl: l.url,
        });
      }
    }
  }

  if (qualityArchives.length === 0) return [];

  const fetched = await Promise.allSettled(
    qualityArchives.map(async (qa) => {
      const res = await axios.get<string>(qa.archiveUrl, {
        headers: {
          "User-Agent":
            commonHeaders["User-Agent"] ||
            "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          Accept: "text/html,application/xhtml+xml,*/*",
          Referer: refererUrl,
        },
        timeout: 14000,
      });
      return { qa, html: String(res.data || "") };
    }),
  );

  const epMap = new Map<number, EpisodeBucket>();

  for (const res of fetched) {
    if (res.status !== "fulfilled" || !res.value.html) continue;
    const { qa, html } = res.value;
    const $ = cheerio.load(html);

    $("a[href]").each((_, el) => {
      const a = $(el);
      const href = (a.attr("href") || "").trim();
      if (!href || href.startsWith("#") || !isMoviesModArchiveHref(href)) return;

      const txt = a.text().replace(/\s+/g, " ").trim();
      const parentTxt = a.closest("h2, h3, h4, h5, p").text().replace(/\s+/g, " ").trim();
      const combined = `${txt} ${parentTxt}`;
      if (/batch|all episodes|zip|comment section/i.test(combined)) return;

      const epM =
        combined.match(/\bEpisode\s*0*(\d+)\b/i) ||
        combined.match(/\bEp\.?\s*0*(\d+)\b/i) ||
        combined.match(/\bS\d{1,2}E0*(\d+)\b/i);
      if (!epM) return;

      const epNum = parseInt(epM[1], 10);
      if (!Number.isFinite(epNum) || epNum <= 0) return;

      addEpSource(epMap, epNum, {
        quality: qa.quality,
        qualityLabel: qa.qualityLabel,
        size: qa.size,
        archiveUrl: qa.archiveUrl,
        epUrl: href,
        imdbId: qa.imdbId,
        audioHint: qa.audioHint,
      });
    });
  }

  return Array.from(epMap.values())
    .sort((a, b) => a.epNum - b.epNum)
    .map((bucket) => {
      bucket.sources.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
      const qSummary = bucket.sources
        .map((s) => (s.size ? `${s.quality}p (${s.size})` : `${s.quality}p`))
        .join(" | ");
      return {
        title: `Episode ${bucket.epNum} • ${qSummary}`,
        description: bucket.sources[0]?.audioHint || undefined,
        link: encodeBundle("mm_ep", bucket.sources),
      };
    });
};
