import { EpisodeLink, ProviderContext } from "../types";
import {
  collectPageSourceLinks,
  decodeBundle,
  encodeBundle,
  getBaseUrl,
  normalizeUrl,
  parseQualityAndSize,
  QualityArchiveLink,
} from "./helpers";

interface EpisodeBucket {
  epNum: number;
  title: string;
  sources: QualityArchiveLink[];
}

function addSource(
  episodeMap: Map<number, EpisodeBucket>,
  epNum: number,
  source: QualityArchiveLink,
  customTitle?: string,
): void {
  let bucket = episodeMap.get(epNum);
  if (!bucket) {
    bucket = {
      epNum,
      title: customTitle || `Episode ${epNum}`,
      sources: [],
    };
    episodeMap.set(epNum, bucket);
  }
  const key = source.directUrl || source.vcloudUrl || source.gdflixUrl || source.archiveUrl;
  const exists = bucket.sources.some(
    (s) => (s.directUrl || s.vcloudUrl || s.gdflixUrl || s.archiveUrl) === key,
  );
  if (!exists) {
    bucket.sources.push(source);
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

  const inlineArchives = decodeBundle<QualityArchiveLink[]>(url, "season_bundle");
  let qualityArchives: QualityArchiveLink[] = [];
  let refererUrl = `${baseUrl}/`;

  if (inlineArchives && inlineArchives.length > 0) {
    qualityArchives = inlineArchives;
  } else {
    const seasonUrl = normalizeUrl(url, baseUrl);
    refererUrl = seasonUrl;
    const res = await axios.get<string>(seasonUrl, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
    });
    const links = collectPageSourceLinks(cheerio, res.data);
    for (const item of links) {
      if (/\bzip\b/i.test(item.text)) continue;
      const parsed = parseQualityAndSize(item.text);
      qualityArchives.push({
        quality: parsed.quality,
        qualityLabel: parsed.qualityLabel,
        size: parsed.size,
        archiveUrl: item.url,
      });
    }
  }

  const fetched = await Promise.allSettled(
    qualityArchives.map(async (qa) => {
      const res = await axios.get<string>(qa.archiveUrl, {
        headers: { ...commonHeaders, Referer: refererUrl },
      });
      return { qa, html: res.data };
    }),
  );

  const episodeMap = new Map<number, EpisodeBucket>();
  const completePackSources: QualityArchiveLink[] = [];

  for (const result of fetched) {
    if (result.status !== "fulfilled") continue;
    const { qa, html } = result.value;
    const $ep = cheerio.load(html);
    const originMatch = qa.archiveUrl.match(/^(https?:\/\/[^/]+)/i);
    const archiveOrigin = originMatch?.[1] || "https://bollydrive.bond";

    // Layout A: bollydrive.bond/episodes/<id> uses a.ep-row
    const rows = $ep("a.ep-row[href]");
    if (rows.length > 0) {
      rows.each((_, rEl) => {
        const row = $ep(rEl);
        const fileUrl = normalizeUrl(row.attr("href") || "", archiveOrigin);
        if (!fileUrl) return;

        const epName = row.find(".ep-name").text().trim();
        const epFile = row.find(".ep-file").text().trim();
        const epMatch =
          epName.match(/\bEpisode\s*0*(\d+)\b/i) ||
          epFile.match(/\b(?:S\d{1,2})?\s*E(?:P)?\s*0*(\d+)\b/i);
        if (!epMatch) return;
        const epNum = parseInt(epMatch[1], 10);
        if (!Number.isFinite(epNum)) return;

        const parsed = parseQualityAndSize(`${epFile} ${qa.qualityLabel}`);
        addSource(episodeMap, epNum, {
          quality: parsed.quality || qa.quality,
          qualityLabel: parsed.qualityLabel || qa.qualityLabel,
          size: qa.size || parsed.size,
          archiveUrl: fileUrl,
        });
      });
      continue;
    }

    // Layout B: dd.bollydrive.bond/genxfm.../ episode-wise blocks (e.g. "-:Episodes: 1:-")
    let matchedDdEpisodes = 0;
    $ep("h3, h4, h5").each((_, hEl) => {
      const hTxt = $ep(hEl).text().replace(/\s+/g, " ").trim();
      const epM = hTxt.match(
        /Episodes?\s*:\s*0*(\d+)(?:\s*[-–]\s*0*(\d+))?/i,
      );
      if (!epM) return;
      const startEp = parseInt(epM[1], 10);
      if (!Number.isFinite(startEp)) return;
      const endEp = epM[2] ? parseInt(epM[2], 10) : null;
      const customTitle = endEp
        ? `Episodes ${startEp}-${endEp}`
        : `Episode ${startEp}`;

      const nextBlock = $ep(hEl).next("p, div");
      nextBlock.find("a[href]").each((__, aEl) => {
        const href = ($ep(aEl).attr("href") || "").trim();
        if (!href || /^#/.test(href)) return;
        const abs = normalizeUrl(href, archiveOrigin);
        if (/dd\.bollydrive\..*__direct_download/i.test(abs)) {
          matchedDdEpisodes++;
          addSource(
            episodeMap,
            startEp,
            {
              quality: qa.quality,
              qualityLabel: qa.qualityLabel,
              size: qa.size,
              archiveUrl: qa.archiveUrl,
              directUrl: abs,
            },
            customTitle,
          );
        } else if (/vcloud\./i.test(abs)) {
          matchedDdEpisodes++;
          addSource(
            episodeMap,
            startEp,
            {
              quality: qa.quality,
              qualityLabel: qa.qualityLabel,
              size: qa.size,
              archiveUrl: qa.archiveUrl,
              vcloudUrl: abs,
            },
            customTitle,
          );
        } else if (/gdflix\./i.test(abs)) {
          matchedDdEpisodes++;
          addSource(
            episodeMap,
            startEp,
            {
              quality: qa.quality,
              qualityLabel: qa.qualityLabel,
              size: qa.size,
              archiveUrl: qa.archiveUrl,
              gdflixUrl: abs,
            },
            customTitle,
          );
        }
      });
    });
    if (matchedDdEpisodes > 0) continue;

    // Layout C: links.bollydrive.bond/archives/<id> uses <h3><a href=".../file/...">Episode N</a></h3>
    let matchedArchiveEps = 0;
    $ep(".entry-content a[href], h3 a[href]").each((_, aEl) => {
      const a = $ep(aEl);
      const rawHref = a.attr("href") || "";
      if (!/\/file\//i.test(rawHref) && !/bollydrive\.bond\/file/i.test(rawHref)) {
        return;
      }
      const fileUrl = normalizeUrl(rawHref, archiveOrigin);
      if (!fileUrl) return;

      const txt = a.text().replace(/\s+/g, " ").trim();
      const epMatch = txt.match(/\b(?:Episode|EP)\s*0*(\d+)\b/i);
      if (!epMatch) return;
      const epNum = parseInt(epMatch[1], 10);
      if (!Number.isFinite(epNum)) return;

      matchedArchiveEps++;
      addSource(episodeMap, epNum, {
        quality: qa.quality,
        qualityLabel: qa.qualityLabel,
        size: qa.size,
        archiveUrl: fileUrl,
      });
    });
    if (matchedArchiveEps > 0) continue;

    // Layout D: Complete-season single pack on dd.bollydrive.bond (no Episode N headings)
    if (/dd\.bollydrive\.|\/genxfm|\/file\//i.test(qa.archiveUrl)) {
      completePackSources.push(qa);
    }
  }

  if (episodeMap.size === 0 && completePackSources.length > 0) {
    const qSummary = Array.from(
      new Set(
        completePackSources.map((s) =>
          s.size ? `${s.quality}p (${s.size})` : `${s.quality}p`,
        ),
      ),
    ).join(" | ");
    return [
      {
        title: qSummary ? `Complete Season • ${qSummary}` : "Complete Season",
        link: encodeBundle("ep_bundle", completePackSources),
      },
    ];
  }

  return Array.from(episodeMap.values())
    .sort((a, b) => a.epNum - b.epNum)
    .map((ep) => {
      const uniqQ = Array.from(
        new Set(
          ep.sources.map((s) =>
            s.size ? `${s.quality}p (${s.size})` : `${s.quality}p`,
          ),
        ),
      );
      return {
        title: uniqQ.length > 0 ? `${ep.title} • ${uniqQ.join(" | ")}` : ep.title,
        link: encodeBundle("ep_bundle", ep.sources),
      };
    });
};
