import { EpisodeLink, ProviderContext } from "../types";
import {
  cleanSynopsis,
  decodeRef,
  encodeRef,
  fetchAniPmJson,
  formatBytes,
  normalizeUrl,
} from "./helpers";

interface AniPmEpisodeRaw {
  number: number;
  title?: string;
  description?: string;
  thumbnail?: string;
  runtimeSeconds?: number;
  runtime?: number;
}

interface AniPmDetail {
  id: number;
  source?: string;
  slug?: string | null;
  title?: string;
  anilistId?: number | string | null;
  malId?: number | string | null;
  episodeCount?: number | null;
  duration?: string | number | null;
  episodes?: AniPmEpisodeRaw[];
}

interface InventoryResp {
  titles?: Record<
    string,
    {
      total?: number;
      e?: [number, number, number, number][];
    }
  >;
}

interface QualitiesResp {
  rungs?: { height: number; bitrate: number }[];
}

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef(url);
  if (!ref || !ref.id) return [];

  const lookupId =
    ref.source === "anilist"
      ? ref.anilistId || (ref.id > 1000000 ? ref.id - 1000000 : ref.id)
      : ref.id;

  const detailPath =
    ref.source === "anilist"
      ? `/api/anime/ani/${lookupId}`
      : `/api/anime/series/${lookupId}`;

  const anilistGuess =
    ref.anilistId || (ref.source === "anilist" ? lookupId : 0);

  const [detailRes, invRes, qualRes] = await Promise.allSettled([
    fetchAniPmJson<AniPmDetail>(detailPath, providerContext),
    anilistGuess
      ? fetchAniPmJson<InventoryResp>(
          `/api/anime/inventory?anilistIds=${anilistGuess}`,
          providerContext,
        )
      : Promise.resolve(null),
    anilistGuess
      ? fetchAniPmJson<QualitiesResp>(
          `/api/anime/beta-server/${anilistGuess}/qualities?ep=1`,
          providerContext,
        )
      : Promise.resolve(null),
  ]);

  if (detailRes.status !== "fulfilled") return [];
  const { data: detail, baseUrl } = detailRes.value;
  const anilistId = detail.anilistId
    ? parseInt(String(detail.anilistId), 10)
    : anilistGuess || undefined;
  const malId = detail.malId
    ? parseInt(String(detail.malId), 10)
    : ref.malId;
  const source: "settlar" | "anilist" =
    detail.source === "anilist" ? "anilist" : "settlar";

  const invDurations = new Map<number, number>();
  if (invRes.status === "fulfilled" && invRes.value?.data?.titles && anilistId) {
    const entry = invRes.value.data.titles[String(anilistId)];
    if (Array.isArray(entry?.e)) {
      for (const row of entry.e) {
        if (Array.isArray(row) && row[0] && row[3]) {
          invDurations.set(row[0], row[3]);
        }
      }
    }
  }

  const rungs =
    qualRes.status === "fulfilled" && Array.isArray(qualRes.value?.data?.rungs)
      ? qualRes.value.data.rungs
      : [];

  const formatQualitySummary = (durSec: number): string => {
    if (!rungs.length || !durSec) return "";
    return rungs
      .filter((r) => r.height && r.bitrate)
      .slice(0, 3)
      .map((r) => {
        const sz = formatBytes((r.bitrate * durSec) / 8);
        return sz ? `${r.height}p (~${sz})` : `${r.height}p`;
      })
      .join(" | ");
  };

  const rawEpisodes = Array.isArray(detail.episodes) ? detail.episodes : [];
  if (rawEpisodes.length > 0) {
    return rawEpisodes
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((ep) => {
        const durSec =
          ep.runtimeSeconds ||
          invDurations.get(ep.number) ||
          (ep.runtime ? ep.runtime * 60 : ref.dur || 1440);
        const qSum = formatQualitySummary(durSec);
        const cleanEpTitle = ep.title?.trim();
        const titlePrefix =
          cleanEpTitle && !/^Episode\s*\d+$/i.test(cleanEpTitle)
            ? `Episode ${ep.number}: ${cleanEpTitle}`
            : `Episode ${ep.number}`;
        return {
          title: qSum ? `${titlePrefix} • ${qSum}` : titlePrefix,
          link: encodeRef({
            id: detail.id,
            source,
            slug: detail.slug || ref.slug,
            anilistId,
            malId,
            title: detail.title || ref.title,
            ep: ep.number,
            dur: durSec,
          }),
          description: cleanSynopsis(ep.description) || undefined,
          image: normalizeUrl(ep.thumbnail, baseUrl) || undefined,
        };
      });
  }

  const total = Number(detail.episodeCount || 0);
  if (total <= 0) return [];

  const out: EpisodeLink[] = [];
  for (let n = 1; n <= total; n++) {
    const durSec = invDurations.get(n) || ref.dur || 1440;
    const qSum = formatQualitySummary(durSec);
    out.push({
      title: qSum ? `Episode ${n} • ${qSum}` : `Episode ${n}`,
      link: encodeRef({
        id: detail.id,
        source,
        slug: detail.slug || ref.slug,
        anilistId,
        malId,
        title: detail.title || ref.title,
        ep: n,
        dur: durSec,
      }),
    });
  }
  return out;
};
