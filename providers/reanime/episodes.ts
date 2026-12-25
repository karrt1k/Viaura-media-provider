import { EpisodeLink, ProviderContext } from "../types";
import {
  decodeRef,
  encodeRef,
  parseDurationMin,
  pickTitle,
  ReanimeAnimeItem,
  reanimeFetchJson,
} from "./helpers";

interface ReanimeEpItem {
  episode_number?: number;
  title?: string;
  title_romanji?: string;
  description?: string;
  duration?: number;
  aired?: string;
  thumbnail?: string;
  subbed?: boolean;
  dubbed?: boolean;
  is_filler?: boolean;
  is_recap?: boolean;
}

interface EpisodesApiResp {
  data?: ReanimeEpItem[];
  total?: number;
  totalPages?: number;
}

export const getEpisodes = async function ({
  url,
  signal,
  providerContext,
}: {
  url: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef(url);
  if (!ref || !ref.slug) return [];

  let anilistId = ref.id || 0;
  let malId = ref.malId || 0;
  let durSec = ref.dur || 1440;
  let baseTitle = ref.title || ref.slug;
  let hasSub = ref.hasSub !== false;
  let hasDub = Boolean(ref.hasDub);

  if (!anilistId) {
    const infoRes = await reanimeFetchJson<ReanimeAnimeItem>(
      `/api/v1/anime/${encodeURIComponent(ref.slug)}`,
      providerContext,
      signal,
      6000,
    );
    if (infoRes?.data) {
      anilistId = Number(infoRes.data.anilist_id || 0);
      malId = Number(infoRes.data.mal_id || malId || 0);
      durSec = parseDurationMin(infoRes.data.duration) * 60;
      baseTitle = pickTitle(infoRes.data.title, baseTitle);
      hasSub = Number(infoRes.data.subbed || 0) > 0 || Number(infoRes.data.dubbed || 0) === 0;
      hasDub = Number(infoRes.data.dubbed || 0) > 0;
    }
  }

  const limit = 100;
  const firstRes = await reanimeFetchJson<EpisodesApiResp>(
    `/api/v1/anime/${encodeURIComponent(ref.slug)}/episodes?limit=${limit}&offset=0`,
    providerContext,
    signal,
    8000,
  );
  const allItems: ReanimeEpItem[] = [...(firstRes?.data?.data || [])];
  const totalPages = Math.min(
    20,
    Number(firstRes?.data?.totalPages || Math.ceil((firstRes?.data?.total || 0) / limit) || 1),
  );

  if (totalPages > 1) {
    const pageIndices: number[] = [];
    for (let p = 1; p < totalPages; p++) pageIndices.push(p);
    const extra = await Promise.allSettled(
      pageIndices.map((p) =>
        reanimeFetchJson<EpisodesApiResp>(
          `/api/v1/anime/${encodeURIComponent(ref.slug)}/episodes?limit=${limit}&offset=${p * limit}`,
          providerContext,
          signal,
          8000,
        ),
      ),
    );
    for (const r of extra) {
      if (r.status === "fulfilled" && Array.isArray(r.value?.data?.data)) {
        allItems.push(...r.value.data.data);
      }
    }
  }

  const seenEp = new Set<number>();
  const out: EpisodeLink[] = [];
  allItems.sort(
    (a, b) => Number(a?.episode_number || 0) - Number(b?.episode_number || 0),
  );

  for (const ep of allItems) {
    const epNum = Number(ep?.episode_number || 0);
    if (!epNum || epNum <= 0 || seenEp.has(epNum)) continue;
    seenEp.add(epNum);

    const epTitleRaw = String(ep.title || ep.title_romanji || "").trim();
    const cleanEpTitle =
      epTitleRaw && !new RegExp(`^Episode\\s*${epNum}$`, "i").test(epTitleRaw)
        ? epTitleRaw
        : "";
    const epSub = ep.subbed !== false;
    const epDub = Boolean(ep.dubbed || hasDub);
    const audioTag = epSub && epDub ? "Sub/Dub" : epDub ? "Dub" : "Sub";

    const flags: string[] = [];
    if (ep.aired) flags.push(String(ep.aired).slice(0, 10));
    if (ep.is_filler) flags.push("Filler");
    if (ep.is_recap) flags.push("Recap");
    if (ep.description) flags.push(String(ep.description).trim());

    const epDurSec =
      ep.duration && Number(ep.duration) > 0
        ? Number(ep.duration) * 60
        : durSec;

    out.push({
      title: cleanEpTitle
        ? `Episode ${epNum}: ${cleanEpTitle} • ${audioTag}`
        : `Episode ${epNum} • ${audioTag}`,
      link: encodeRef({
        slug: ref.slug,
        id: anilistId,
        malId,
        ep: epNum,
        dur: epDurSec,
        title: baseTitle,
        hasSub: epSub || hasSub,
        hasDub: epDub,
      }),
      description: flags.join(" • ") || undefined,
      image: ep.thumbnail || undefined,
    });
  }

  return out;
};
