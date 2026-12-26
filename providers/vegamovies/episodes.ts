import { EpisodeLink, ProviderContext } from "../types";
import {
  collectPageSourceLinks,
  decodeBundle,
  encodeBundle,
  getBaseUrl,
  isVegaWrapperHref,
  normalizeUrl,
  parseQualityAndSize,
  vegaFetchHtml,
  VegaHostLink,
  VegaQualityItem,
} from "./helpers";

interface EpisodeBucket {
  epNum: number;
  qualities: VegaQualityItem[];
}

function addEpQuality(
  map: Map<number, EpisodeBucket>,
  epNum: number,
  item: VegaQualityItem,
): void {
  let bucket = map.get(epNum);
  if (!bucket) {
    bucket = { epNum, qualities: [] };
    map.set(epNum, bucket);
  }
  const existing = bucket.qualities.find((q) => q.quality === item.quality);
  if (existing) {
    if (item.hosts?.length) {
      existing.hosts = existing.hosts || [];
      for (const h of item.hosts) {
        if (!existing.hosts.some((eh) => eh.url === h.url)) {
          existing.hosts.push(h);
        }
      }
    }
  } else {
    bucket.qualities.push(item);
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

  let qualityWrappers = decodeBundle<VegaQualityItem[]>(url, "vg_season") || [];
  let refererUrl = `${baseUrl}/`;

  if (qualityWrappers.length === 0) {
    const seasonUrl = normalizeUrl(url, baseUrl);
    refererUrl = seasonUrl;
    const html = await vegaFetchHtml(seasonUrl, providerContext, undefined, `${baseUrl}/`, true);
    if (html) {
      const links = collectPageSourceLinks(cheerio, html);
      const seenUrl = new Set<string>();
      for (const l of links) {
        if (seenUrl.has(l.url) || /\bbatch\b|\bzip\b/i.test(l.text)) continue;
        seenUrl.add(l.url);
        const parsed = parseQualityAndSize(`${l.headingHint} ${l.text}`);
        qualityWrappers.push({
          quality: parsed.quality,
          qualityLabel: parsed.qualityLabel,
          size: parsed.size,
          wrapperUrl: l.url,
        });
      }
    }
  }

  if (qualityWrappers.length === 0) return [];

  const fetched = await Promise.allSettled(
    qualityWrappers.map(async (qw) => {
      const res = await axios.get<string>(qw.wrapperUrl, {
        headers: {
          "User-Agent":
            commonHeaders["User-Agent"] ||
            "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          Accept: "text/html,application/xhtml+xml,*/*",
          Referer: refererUrl,
        },
        timeout: 14000,
      });
      return { qw, html: String(res.data || "") };
    }),
  );

  const epMap = new Map<number, EpisodeBucket>();
  const completeItems: VegaQualityItem[] = [];

  for (const res of fetched) {
    if (res.status !== "fulfilled" || !res.value.html) continue;
    const { qw, html } = res.value;
    const $ = cheerio.load(html);
    const content = $(".entry-content, main, body").first();

    let foundEpHeadings = false;

    content.find("h3, h4, h5").each((_, hEl) => {
      const headingText = $(hEl).text().replace(/\s+/g, " ").trim();
      const epM =
        headingText.match(/\bEpisode\s*0*(\d+)\b/i) ||
        headingText.match(/\bEp\.?\s*0*(\d+)\b/i) ||
        headingText.match(/\bE0*(\d+)\b/i);
      if (!epM) return;

      const epNum = parseInt(epM[1], 10);
      if (!Number.isFinite(epNum) || epNum <= 0) return;

      // Collect links inside next sibling paragraph(s) until next heading
      const hosts: VegaHostLink[] = [];
      let next = $(hEl).next();
      let hops = 0;
      while (next.length && hops < 4) {
        if (next.is("h2, h3, h4, h5")) break;
        next.find("a[href]").each((__, aEl) => {
          const href = ($(aEl).attr("href") || "").trim();
          const txt = $(aEl).text().replace(/\s+/g, " ").trim();
          if (href && isVegaWrapperHref(href) && !/zip|telegram/i.test(`${txt} ${href}`)) {
            hosts.push({ name: txt, url: href });
          }
        });
        if (next.is("a[href]")) {
          const href = (next.attr("href") || "").trim();
          const txt = next.text().replace(/\s+/g, " ").trim();
          if (href && isVegaWrapperHref(href) && !/zip|telegram/i.test(`${txt} ${href}`)) {
            hosts.push({ name: txt, url: href });
          }
        }
        next = next.next();
        hops++;
      }

      if (hosts.length > 0) {
        foundEpHeadings = true;
        addEpQuality(epMap, epNum, {
          quality: qw.quality,
          qualityLabel: qw.qualityLabel,
          size: qw.size,
          wrapperUrl: qw.wrapperUrl,
          hosts,
          imdbId: qw.imdbId,
          audioHint: qw.audioHint,
        });
      }
    });

    // If a wrapper page had flat links (no Episode headings), collect as Complete Episode 1 / Pack
    if (!foundEpHeadings) {
      const flatHosts: VegaHostLink[] = [];
      content.find("a[href]").each((_, aEl) => {
        const href = ($(aEl).attr("href") || "").trim();
        const txt = $(aEl).text().replace(/\s+/g, " ").trim();
        if (href && isVegaWrapperHref(href) && !/vegamoviesgoat\.|zip|telegram/i.test(`${txt} ${href}`)) {
          flatHosts.push({ name: txt, url: href });
        }
      });
      if (flatHosts.length > 0) {
        completeItems.push({
          ...qw,
          hosts: flatHosts,
        });
      }
    }
  }

  const out: EpisodeLink[] = Array.from(epMap.values())
    .sort((a, b) => a.epNum - b.epNum)
    .map((bucket) => {
      bucket.qualities.sort(
        (a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0),
      );
      const qSummary = bucket.qualities
        .map((q) => (q.size ? `${q.quality}p (${q.size})` : `${q.quality}p`))
        .join(" | ");
      return {
        title: `Episode ${bucket.epNum} • ${qSummary}`,
        description: bucket.qualities[0]?.audioHint || undefined,
        link: encodeBundle("vg_ep", bucket.qualities),
      };
    });

  if (out.length === 0 && completeItems.length > 0) {
    completeItems.sort(
      (a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0),
    );
    const qSummary = completeItems
      .map((q) => (q.size ? `${q.quality}p (${q.size})` : `${q.quality}p`))
      .join(" | ");
    out.push({
      title: `Episode 1 • ${qSummary}`,
      description: completeItems[0]?.audioHint || undefined,
      link: encodeBundle("vg_ep", completeItems),
    });
  }

  return out;
};
