import { EpisodeLink, ProviderContext } from "../types";
import {
  AlphaEpGroupRef,
  AlphaQualityDl,
  AlphaQualityRoute,
  AlphaStreamRef,
  alphaFetchHtml,
  cleanText,
  decodeRef,
  encodeRef,
  qualityDisplay,
  shortQualityFromLabel,
} from "./helpers";

export interface ParsedEpRow {
  epNum: number;
  label: string;
  dlPath: string;
  audioType: string;
}

export function parseEpisodeListHtml(
  html: string,
  cheerio: ProviderContext["cheerio"],
): ParsedEpRow[] {
  const $ = cheerio.load(html);
  const out: ParsedEpRow[] = [];
  const seen = new Set<number>();

  $(".episode-item a.episode-link[href*='/download/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    const txt = cleanText($(el).text());
    const aria = cleanText($(el).attr("aria-label") || "");
    const itemAudio = cleanText(
      $(el).closest(".episode-item").find(".audio-badge").text(),
    );

    const epM = txt.match(/E0*(\d+)/i) || aria.match(/Episode\s+0*(\d+)/i);
    if (!href || !epM) return;
    const epNum = parseInt(epM[1], 10);
    if (!Number.isFinite(epNum) || epNum <= 0 || seen.has(epNum)) return;
    seen.add(epNum);

    const audioBadge = itemAudio || aria;
    const audioType = /dual/i.test(audioBadge)
      ? "Dual Audio"
      : /dub/i.test(audioBadge)
        ? "Dub"
        : "Sub";

    out.push({
      epNum,
      label: txt || `E${String(epNum).padStart(2, "0")}`,
      dlPath: href,
      audioType,
    });
  });

  return out;
}

export async function aggregateSeasonQualities(
  qualities: AlphaQualityRoute[],
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<
  Map<
    number,
    {
      epNum: number;
      audioType: string;
      qualities: AlphaQualityDl[];
    }
  >
> {
  const merged = new Map<
    number,
    { epNum: number; audioType: string; qualities: AlphaQualityDl[] }
  >();
  if (qualities.length === 0) return merged;

  // Fetch first quality sequentially if no cookie yet, then remaining in parallel to avoid redundant WebView prompts
  const firstQ = qualities[0];
  const restQs = qualities.slice(1);

  const firstRes = await alphaFetchHtml(
    firstQ.episodesPath,
    providerContext,
    signal,
    { allowWebView: true },
  );

  const processPage = (q: AlphaQualityRoute, html: string) => {
    if (!html) return;
    const rows = parseEpisodeListHtml(html, providerContext.cheerio);
    for (const r of rows) {
      let entry = merged.get(r.epNum);
      if (!entry) {
        entry = { epNum: r.epNum, audioType: r.audioType, qualities: [] };
        merged.set(r.epNum, entry);
      } else if (r.audioType === "Dual Audio") {
        entry.audioType = "Dual Audio";
      }
      if (!entry.qualities.some((x) => x.q === q.shortQ)) {
        entry.qualities.push({
          q: q.shortQ,
          label: q.label,
          dlPath: r.dlPath,
        });
      }
    }
  };

  processPage(firstQ, firstRes.html);

  if (restQs.length > 0 && firstRes.html) {
    const restResults = await Promise.allSettled(
      restQs.map((q) =>
        alphaFetchHtml(q.episodesPath, providerContext, signal, {
          allowWebView: false,
        }),
      ),
    );
    restResults.forEach((res, idx) => {
      if (res.status === "fulfilled" && res.value.html) {
        processPage(restQs[idx], res.value.html);
      }
    });
  }

  return merged;
}

export const getEpisodeLinks = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef<AlphaEpGroupRef>("alpha_eps", url);

  let epRoutes: AlphaQualityRoute[] = ref?.qualities || [];
  let animeId = ref?.id || "";
  let season = ref?.season || "1";
  let title = ref?.title || "Anime";
  let malId = ref?.malId;

  if (epRoutes.length === 0) {
    const m = url.match(/\/episodes\/([^/]+)\/([^/]+)\/([^/?#]+)/);
    if (!m) return [];
    animeId = decodeURIComponent(m[1]);
    season = decodeURIComponent(m[2]);
    const label = decodeURIComponent(m[3]);
    epRoutes = [
      {
        label,
        shortQ: shortQualityFromLabel(label),
        episodesPath: url,
      },
    ];
  }

  const merged = await aggregateSeasonQualities(epRoutes, providerContext);
  const episodes: EpisodeLink[] = [];
  const sortedEps = Array.from(merged.values()).sort((a, b) => a.epNum - b.epNum);

  for (const item of sortedEps) {
    item.qualities.sort(
      (a, b) => (parseInt(b.q, 10) || 0) - (parseInt(a.q, 10) || 0),
    );
    const qLabels = item.qualities.map((q) => qualityDisplay(q.q)).join(" | ");
    const audioDesc =
      item.audioType === "Dual Audio"
        ? "Dual Audio (JP + EN)"
        : item.audioType === "Dub"
          ? "English Dub"
          : "Japanese Sub";

    episodes.push({
      title: `Episode ${item.epNum} • ${item.audioType} (${qLabels})`,
      description: `${audioDesc} • AV1 MKV • ${qLabels}`,
      link: encodeRef<AlphaStreamRef>("alpha_stream", {
        id: animeId,
        season,
        ep: item.epNum,
        title,
        audioType: item.audioType,
        malId,
        qualities: item.qualities,
      }),
    });
  }

  return episodes;
};
