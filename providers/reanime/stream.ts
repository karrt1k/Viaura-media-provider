import { ProviderContext, SkipInterval, Stream, TextTracks } from "../types";
import {
  decodeRef,
  extractOrigin,
  fetchAniSkipIntervals,
  fetchFlixcloudChapters,
  getSetting,
  parseMasterPlaylist,
  ReanimeAnimeItem,
  reanimeFetchJson,
  resolvePaheKwikDownload,
  STREAM_API_BASE,
  STREAM_SITE_ORIGIN,
  streamSiteHeaders,
  unwrapAnimetsuProxy,
} from "./helpers";

interface OppaiResp {
  headers?: Record<string, string>;
  sources?: { url?: string; quality?: string; type?: string }[];
  subtitles?: {
    url?: string;
    proxied_url?: string;
    file?: string;
    label?: string;
    lang?: string;
    srclang?: string;
  }[];
  intro?: { start?: number; end?: number } | null;
  outro?: { start?: number; end?: number } | null;
  skips?: {
    op?: { start?: number; end?: number };
    ed?: { start?: number; end?: number };
  } | null;
  error?: string;
}

interface WatchResp {
  url?: string;
  stream_url?: string;
  proxied_url?: string;
  proxied_stream_url?: string;
  referer?: string;
  headers?: Record<string, string>;
  streams?: {
    url?: string;
    proxied_url?: string;
    referer?: string;
    quality?: string;
  }[];
  servers?: {
    skip_data?: { intro?: number[]; outro?: number[] };
  }[];
  subtitles?: {
    url?: string;
    proxied_url?: string;
    file?: string;
    label?: string;
    lang?: string;
    srclang?: string;
  }[];
  tracks?: {
    url?: string;
    proxied_url?: string;
    file?: string;
    label?: string;
    lang?: string;
  }[];
  intro?: { start?: number; end?: number } | null;
  outro?: { start?: number; end?: number } | null;
  error?: string;
}

interface DlResp {
  downloads?: {
    name?: string;
    quality?: string;
    server?: string;
    audio?: string;
    link?: string;
  }[];
}

interface RawCandidate {
  srvLabel: string;
  srvId: string;
  lang: "sub" | "dub";
  srcUrl: string;
  qualityHint: string;
  rawSubs: {
    url?: string;
    proxied_url?: string;
    file?: string;
    label?: string;
    lang?: string;
    srclang?: string;
  }[];
  streamHeaders: Record<string, string>;
}

const OPPAI_SERVERS: { id: string; label: string }[] = [
  { id: "sun", label: "Sun" },
  { id: "aniyan", label: "AniYan" },
];

function isPlayableUrlExt(url: string): boolean {
  const path = url.split("?")[0].split("#")[0].toLowerCase();
  return (
    path.endsWith(".m3u8") ||
    path.endsWith(".mp4") ||
    path.endsWith(".mkv") ||
    path.endsWith(".mpd")
  );
}

function buildDirectHeaders(
  ua: string,
  unwrappedRef: string,
  unwrappedOrigin: string,
  fallbackHeaders?: Record<string, string>,
): Record<string, string> {
  const ref =
    unwrappedRef ||
    fallbackHeaders?.Referer ||
    fallbackHeaders?.referer ||
    `${STREAM_SITE_ORIGIN}/`;
  const origin = unwrappedOrigin || extractOrigin(ref);
  const out: Record<string, string> = {
    "User-Agent": ua,
    Accept: "*/*",
    Referer: ref,
  };
  if (origin) out.Origin = origin;
  return out;
}

function mapSubtitles(
  rawSubs: RawCandidate["rawSubs"] | undefined,
  extraSubs: TextTracks,
): TextTracks {
  const out: TextTracks = [];
  const seen = new Set<string>();
  const add = (uri: string, title: string, language: string) => {
    const clean = unwrapAnimetsuProxy(uri).url;
    const cleanPath = clean.split("?")[0].split("#")[0].toLowerCase();
    if (
      !clean ||
      seen.has(clean) ||
      cleanPath.endsWith(".m3u8") ||
      /thumb|sprite|bif/i.test(clean)
    ) {
      return;
    }
    seen.add(clean);
    out.push({
      title: title || "Subtitles",
      language: (language || title || "en").slice(0, 8),
      type: cleanPath.endsWith(".srt")
        ? "application/x-subrip"
        : cleanPath.endsWith(".ttml")
          ? "application/ttml+xml"
          : "text/vtt",
      uri: clean,
    });
  };
  for (const s of rawSubs || []) {
    const chosen = s?.url || s?.file || s?.proxied_url;
    if (!chosen) continue;
    add(
      chosen,
      s.label || s.lang || "Subtitles",
      s.srclang || s.lang || s.label || "en",
    );
  }
  for (const s of extraSubs) {
    add(s.uri, s.title, s.language);
  }
  return out;
}

export const getStream = async function ({
  link,
  type,
  signal,
  providerContext,
  isDownload,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  void type;
  const ref = decodeRef(link);
  if (!ref) return [];

  let aniId = ref.id || 0;
  let malId = ref.malId || 0;
  let hasSub = ref.hasSub !== false;
  let hasDub = Boolean(ref.hasDub);

  if (!aniId && ref.slug) {
    const infoRes = await reanimeFetchJson<ReanimeAnimeItem>(
      `/api/v1/anime/${encodeURIComponent(ref.slug)}`,
      providerContext,
      signal,
      5000,
    );
    if (infoRes?.data) {
      aniId = Number(infoRes.data.anilist_id || 0);
      malId = Number(infoRes.data.mal_id || malId || 0);
      hasSub =
        Number(infoRes.data.subbed || 0) > 0 ||
        Number(infoRes.data.dubbed || 0) === 0;
      hasDub = Number(infoRes.data.dubbed || 0) > 0;
    }
  }
  if (!aniId) return [];

  const [preferredAudio, preferredQuality, autoSubtitles] = await Promise.all([
    getSetting<string>(providerContext, "preferredAudio", "auto"),
    getSetting<string>(providerContext, "preferredQuality", "auto"),
    getSetting<boolean>(providerContext, "autoSubtitles", true),
  ]);

  const ep = ref.ep || 1;
  const durSec = ref.dur || 1440;
  malId = malId || aniId;
  const apiOrigin = extractOrigin(STREAM_API_BASE) || "https://api.animetsu.site";
  const reqHeaders = streamSiteHeaders(providerContext);

  const audioModes: ("sub" | "dub")[] =
    preferredAudio === "dub"
      ? !hasSub
        ? ["dub"]
        : ["dub", "sub"]
      : preferredAudio === "sub"
        ? hasDub
          ? ["sub", "dub"]
          : ["sub"]
        : !hasDub
          ? ["sub"]
          : ["sub", "dub"];

  const oppaiJobs: { srv: { id: string; label: string }; lang: "sub" | "dub" }[] =
    [];
  const watchJobs: {
    provider: "anikoto" | "strmcx";
    label: string;
    srvId: string;
    defaultRef: string;
    lang: "sub" | "dub";
  }[] = [];

  for (const lang of audioModes) {
    for (const srv of OPPAI_SERVERS) {
      oppaiJobs.push({ srv, lang });
    }
    watchJobs.push({
      provider: "anikoto",
      label: "Bee",
      srvId: "bee",
      defaultRef: "https://megaplay.buzz/",
      lang,
    });
    watchJobs.push({
      provider: "strmcx",
      label: "Sun",
      srvId: "sun",
      defaultRef: "https://strm.cx/",
      lang,
    });
  }

  const skipsPromise = Promise.all([
    fetchFlixcloudChapters(aniId, malId, ep, providerContext, signal),
    fetchAniSkipIntervals(malId, ep, durSec, providerContext, signal),
  ]);

  const dlPromise = isDownload
    ? Promise.allSettled(
        audioModes.map((lang) =>
          providerContext.axios.get<DlResp>(
            `${STREAM_API_BASE}/dl/${aniId}/${ep}?audio=${lang}`,
            { headers: reqHeaders, timeout: 6500, signal },
          ),
        ),
      )
    : Promise.resolve([]);

  const oppaiPromise = Promise.allSettled(
    oppaiJobs.map(async ({ srv, lang }) => {
      const res = await providerContext.axios.get<OppaiResp>(
        `${STREAM_API_BASE}/oppai/${aniId}/${ep}?server=${srv.id}&source_type=${lang}`,
        { headers: reqHeaders, timeout: 8500, signal },
      );
      const data =
        typeof res.data === "string"
          ? (JSON.parse(res.data) as OppaiResp)
          : res.data;
      return { srv, lang, data };
    }),
  );

  const watchPromise = Promise.allSettled(
    watchJobs.map(async (job) => {
      const res = await providerContext.axios.get<WatchResp>(
        `${apiOrigin}/watch/${job.provider}/${aniId}/${job.lang}/${job.provider}-${ep}`,
        { headers: reqHeaders, timeout: 8500, signal },
      );
      const data =
        typeof res.data === "string"
          ? (JSON.parse(res.data) as WatchResp)
          : res.data;
      return { job, data };
    }),
  );

  const [oppaiSettled, watchSettled, [flixChapters, aniSkips], dlSettled] =
    await Promise.all([oppaiPromise, watchPromise, skipsPromise, dlPromise]);

  const skips: SkipInterval[] = [];
  const seenSkip = new Set<string>();
  const pushSkip = (s: SkipInterval) => {
    if (s.to <= s.from) return;
    const key = `${s.title}:${s.from}:${s.to}`;
    if (!seenSkip.has(key)) {
      seenSkip.add(key);
      skips.push(s);
    }
  };
  for (const s of flixChapters) pushSkip(s);
  for (const s of aniSkips) pushSkip(s);

  const rawCandidates: RawCandidate[] = [];
  const seenCandidateKeys = new Set<string>();
  const seenSrvLang = new Set<string>();

  const pushCandidate = (c: RawCandidate) => {
    const key = `${c.lang}:${c.srcUrl}`;
    const slKey = `${c.srvId}:${c.lang}`;
    if (
      !c.srcUrl ||
      !isPlayableUrlExt(c.srcUrl) ||
      seenCandidateKeys.has(key) ||
      (c.srvId === "sun" && seenSrvLang.has(slKey))
    ) {
      return;
    }
    seenCandidateKeys.add(key);
    seenSrvLang.add(slKey);
    rawCandidates.push(c);
  };

  for (const r of oppaiSettled) {
    if (r.status !== "fulfilled") continue;
    const { srv, lang, data } = r.value;
    if (
      !data ||
      data.error ||
      !Array.isArray(data.sources) ||
      data.sources.length === 0
    ) {
      continue;
    }
    if (data.intro?.end && data.intro.end > (data.intro.start || 0)) {
      pushSkip({
        title: "Intro",
        from: Math.round(data.intro.start || 0),
        to: Math.round(data.intro.end),
      });
    }
    if (data.outro?.end && data.outro.end > (data.outro.start || 0)) {
      pushSkip({
        title: "Outro",
        from: Math.round(data.outro.start || 0),
        to: Math.round(data.outro.end),
      });
    }
    if (data.skips?.op?.end && data.skips.op.end > (data.skips.op.start || 0)) {
      pushSkip({
        title: "Intro",
        from: Math.round(data.skips.op.start || 0),
        to: Math.round(data.skips.op.end),
      });
    }
    if (data.skips?.ed?.end && data.skips.ed.end > (data.skips.ed.start || 0)) {
      pushSkip({
        title: "Outro",
        from: Math.round(data.skips.ed.start || 0),
        to: Math.round(data.skips.ed.end),
      });
    }
    const firstSrc = data.sources[0];
    if (!firstSrc?.url) continue;
    const unwrapped = unwrapAnimetsuProxy(firstSrc.url);
    if (!unwrapped.url) continue;

    pushCandidate({
      srvLabel: srv.label,
      srvId: srv.id,
      lang,
      srcUrl: unwrapped.url,
      qualityHint: (firstSrc.quality || "1080").replace(/p$/i, ""),
      rawSubs: data.subtitles || [],
      streamHeaders: buildDirectHeaders(
        reqHeaders["User-Agent"],
        unwrapped.ref,
        unwrapped.origin,
        data.headers,
      ),
    });
  }

  for (const r of watchSettled) {
    if (r.status !== "fulfilled") continue;
    const { job, data } = r.value;
    if (!data || data.error) continue;

    if (data.intro?.end && data.intro.end > (data.intro.start || 0)) {
      pushSkip({
        title: "Intro",
        from: Math.round(data.intro.start || 0),
        to: Math.round(data.intro.end),
      });
    }
    if (data.outro?.end && data.outro.end > (data.outro.start || 0)) {
      pushSkip({
        title: "Outro",
        from: Math.round(data.outro.start || 0),
        to: Math.round(data.outro.end),
      });
    }
    const sd = data.servers?.[0]?.skip_data;
    if (sd?.intro && sd.intro.length >= 2 && sd.intro[1] > sd.intro[0]) {
      pushSkip({
        title: "Intro",
        from: Math.round(sd.intro[0]),
        to: Math.round(sd.intro[1]),
      });
    }
    if (sd?.outro && sd.outro.length >= 2 && sd.outro[1] > sd.outro[0]) {
      pushSkip({
        title: "Outro",
        from: Math.round(sd.outro[0]),
        to: Math.round(sd.outro[1]),
      });
    }

    const firstStream = Array.isArray(data.streams) ? data.streams[0] : undefined;
    const rawLink =
      firstStream?.url ||
      data.stream_url ||
      data.url ||
      firstStream?.proxied_url ||
      data.proxied_stream_url ||
      data.proxied_url ||
      "";
    if (!rawLink) continue;
    const unwrapped = unwrapAnimetsuProxy(rawLink);
    if (!unwrapped.url) continue;

    const refUrl =
      unwrapped.ref || firstStream?.referer || data.referer || job.defaultRef;
    pushCandidate({
      srvLabel: job.label,
      srvId: job.srvId,
      lang: job.lang,
      srcUrl: unwrapped.url,
      qualityHint: (firstStream?.quality || "1080").replace(/p$/i, ""),
      rawSubs: Array.isArray(data.subtitles)
        ? data.subtitles
        : Array.isArray(data.tracks)
          ? data.tracks
          : [],
      streamHeaders: buildDirectHeaders(
        reqHeaders["User-Agent"],
        refUrl,
        unwrapped.origin || extractOrigin(refUrl),
        data.headers,
      ),
    });
  }

  const inspected = await Promise.allSettled(
    rawCandidates.map(async (c) => {
      const path = c.srcUrl.split("?")[0].split("#")[0].toLowerCase();
      let topQuality =
        /^\d{3,4}$/.test(c.qualityHint) ? c.qualityHint : "1080";
      let safeQuality = topQuality;
      let estimatedSize = "";
      let audioLanguages: string[] = [];
      let playlistSubs: TextTracks = [];

      if (path.endsWith(".m3u8")) {
        const pl = await providerContext.axios.get<string>(c.srcUrl, {
          headers: c.streamHeaders,
          timeout: 7500,
          signal,
        });
        const text = String(pl.data || "");
        if (!/^\s*#EXTM3U/i.test(text)) return null;

        const parsed = parseMasterPlaylist(text, c.srcUrl, durSec);
        if (parsed.firstVariantUrl) {
          try {
            const vr = await providerContext.axios.get<string>(
              parsed.firstVariantUrl,
              {
                headers: c.streamHeaders,
                timeout: 5500,
                signal,
              },
            );
            const vText = String(vr.data || "");
            if (!/^\s*#EXTM3U/i.test(vText) || !vText.includes("#EXTINF")) {
              return null;
            }
          } catch (err: unknown) {
            const status = (err as { response?: { status?: number } })?.response
              ?.status;
            if (status && status >= 400) return null;
          }
        } else if (!text.includes("#EXTINF")) {
          return null;
        }
        topQuality = parsed.topQuality;
        safeQuality = parsed.safeQuality;
        estimatedSize = parsed.estimatedSize;
        audioLanguages = parsed.audioLanguages;
        playlistSubs = parsed.subtitles;
      }

      if (audioLanguages.length === 0) {
        audioLanguages = [
          c.lang === "dub" ? "English (Dub)" : "Japanese (Sub)",
        ];
      }
      const subs = autoSubtitles ? mapSubtitles(c.rawSubs, playlistSubs) : [];
      const dlPrefix = isDownload ? " Download" : "";
      const audioLabel = audioLanguages.join(" + ");
      const sizeLabel = estimatedSize ? ` [${estimatedSize}]` : "";
      const tags = [...audioLanguages];
      if (audioLanguages.length > 1) tags.unshift("Multi-Audio");

      const stream: Stream = {
        server: `${c.srvLabel}${dlPrefix} • ${audioLabel} • ${topQuality}p${sizeLabel}`,
        link: c.srcUrl,
        type: path.endsWith(".mp4")
          ? "mp4"
          : path.endsWith(".mkv")
            ? "mkv"
            : "m3u8",
        quality: preferredQuality !== "auto" ? preferredQuality : safeQuality,
        tag: estimatedSize || undefined,
        tags: tags.length > 0 ? tags : undefined,
        subtitles: subs.length > 0 ? subs : undefined,
        headers: c.streamHeaders,
        skip: skips.length > 0 ? skips : undefined,
      };
      return {
        stream,
        lang: c.lang,
        srvId: c.srvId,
        q: parseInt(safeQuality, 10) || 1080,
      };
    }),
  );

  const streams: Stream[] = [];
  const seenLinks = new Set<string>();

  if (isDownload && Array.isArray(dlSettled)) {
    const paheTargets: { quality: string; audio: string; link: string }[] = [];
    const seenPahe = new Set<string>();
    for (const r of dlSettled) {
      if (r.status !== "fulfilled") continue;
      const d =
        typeof r.value.data === "string"
          ? (JSON.parse(r.value.data) as DlResp)
          : r.value.data;
      for (const item of d?.downloads || []) {
        if (item?.server !== "pahe" || !item.link || seenPahe.has(item.link)) {
          continue;
        }
        seenPahe.add(item.link);
        paheTargets.push({
          quality: (item.quality || "720").replace(/p$/i, ""),
          audio: item.audio === "dub" ? "English (Dub)" : "Japanese (Sub)",
          link: item.link,
        });
      }
    }

    if (paheTargets.length > 0) {
      const restKwik = await Promise.allSettled(
        paheTargets.slice(0, 4).map(async (pt) => ({
          pt,
          res: await resolvePaheKwikDownload(pt.link, providerContext, signal),
        })),
      );
      for (const rk of restKwik) {
        if (rk.status !== "fulfilled" || !rk.value.res?.mp4Url) continue;
        const { pt, res } = rk.value;
        if (seenLinks.has(res.mp4Url)) continue;
        seenLinks.add(res.mp4Url);
        const sz = res.size ? ` [${res.size}]` : "";
        streams.push({
          server: `Pahe MP4 Download • ${pt.audio} • ${pt.quality}p${sz}`,
          link: res.mp4Url,
          type: "mp4",
          quality: pt.quality,
          tag: res.size || undefined,
          tags: [pt.audio, "Direct MP4"],
          headers: res.headers,
          skip: skips.length > 0 ? skips : undefined,
        });
      }
    }
  }

  const hlsItems: { stream: Stream; score: number }[] = [];
  for (const r of inspected) {
    if (r.status !== "fulfilled" || !r.value) continue;
    const { stream, lang, srvId, q } = r.value;
    if (seenLinks.has(stream.link)) continue;
    seenLinks.add(stream.link);
    let score = q;
    if (preferredAudio !== "auto" && lang === preferredAudio) score += 5000;
    if (srvId === "sun") score += 400;
    else if (srvId === "bee") score += 320;
    else if (srvId === "aniyan") score += 260;
    if (preferredQuality !== "auto" && String(q) === preferredQuality) {
      score += 1000;
    }
    hlsItems.push({ stream, score });
  }
  hlsItems.sort((a, b) => b.score - a.score);
  for (const h of hlsItems) streams.push(h.stream);

  return streams;
};
