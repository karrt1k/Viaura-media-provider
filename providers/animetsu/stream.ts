import { ProviderContext, SkipInterval, Stream, TextTracks } from "../types";
import {
  decodeRef,
  fetchAniSkipIntervals,
  getApiBase,
  getSetting,
  parseMasterPlaylist,
  resolvePaheKwikDownload,
  SITE_ORIGIN,
  siteHeaders,
} from "./helpers";

interface OppaiResp {
  headers?: Record<string, string>;
  sources?: {
    url?: string;
    quality?: string;
    type?: string;
  }[];
  subtitles?: {
    url?: string;
    label?: string;
    lang?: string;
  }[];
  intro?: { start?: number; end?: number } | null;
  outro?: { start?: number; end?: number } | null;
  skips?: {
    op?: { start?: number; end?: number };
    ed?: { start?: number; end?: number };
  } | null;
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

const STREAM_SERVERS: { id: string; label: string }[] = [
  { id: "sun", label: "Sun" },
  { id: "kite", label: "Kite" },
  { id: "pam", label: "Pam" },
  { id: "aniyan", label: "AniYan" },
  { id: "ree", label: "Ree" },
];

function mapSubtitles(
  rawSubs: OppaiResp["subtitles"] | undefined,
  extraSubs: TextTracks,
): TextTracks {
  const out: TextTracks = [];
  const seen = new Set<string>();
  const add = (
    uri: string,
    title: string,
    language: string,
  ) => {
    if (!uri || seen.has(uri) || /thumb|sprite/i.test(uri)) return;
    seen.add(uri);
    out.push({
      title: title || "Subtitles",
      language: (language || title || "en").slice(0, 8),
      type: uri.includes(".srt")
        ? "application/x-subrip"
        : uri.includes(".ttml")
          ? "application/ttml+xml"
          : "text/vtt",
      uri,
    });
  };
  for (const s of rawSubs || []) {
    if (!s?.url) continue;
    const raw = s.url.startsWith("/") ? `https://api.animetsu.site${s.url}` : s.url;
    add(raw, s.label || s.lang || "Subtitles", s.lang || s.label || "en");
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
  if (!ref || !ref.id) return [];

  const [preferredAudio, preferredQuality, autoSubtitles] = await Promise.all([
    getSetting<string>(providerContext, "preferredAudio", "auto"),
    getSetting<string>(providerContext, "preferredQuality", "auto"),
    getSetting<boolean>(providerContext, "autoSubtitles", true),
  ]);

  const ep = ref.ep || 1;
  const durSec = ref.dur || 1440;
  const malId = ref.malId || ref.id;
  const apiBase = await getApiBase(providerContext);
  const reqHeaders = siteHeaders(providerContext);

  const audioModes: ("sub" | "dub")[] =
    preferredAudio === "dub"
      ? ref.hasSub === false
        ? ["dub"]
        : ["dub", "sub"]
      : preferredAudio === "sub"
        ? ref.hasDub
          ? ["sub", "dub"]
          : ["sub"]
        : ref.hasDub === false
          ? ["sub"]
          : ["sub", "dub"];

  // Query all active streaming servers (plus AniSkip & Downloads when requested) in parallel
  const serverRequests: { srv: { id: string; label: string }; lang: "sub" | "dub" }[] = [];
  for (const lang of audioModes) {
    for (const srv of STREAM_SERVERS) {
      // Kite carries Dual-Audio inside a single master.m3u8; only query once when possible
      if (srv.id === "kite" && lang === "dub" && audioModes.includes("sub")) continue;
      serverRequests.push({ srv, lang });
    }
  }

  const aniSkipPromise = fetchAniSkipIntervals(
    malId,
    ep,
    durSec,
    providerContext,
    signal,
  );

  const dlPromise = isDownload
    ? Promise.allSettled(
        audioModes.map((lang) =>
          providerContext.axios.get<DlResp>(
            `${apiBase}/dl/${ref.id}/${ep}?audio=${lang}`,
            { headers: reqHeaders, timeout: 6500, signal },
          ),
        ),
      )
    : Promise.resolve([]);

  const oppaiPromises = Promise.allSettled(
    serverRequests.map(async ({ srv, lang }) => {
      const res = await providerContext.axios.get<OppaiResp>(
        `${apiBase}/oppai/${ref.id}/${ep}?server=${srv.id}&source_type=${lang}`,
        { headers: reqHeaders, timeout: 6500, signal },
      );
      const data =
        typeof res.data === "string"
          ? (JSON.parse(res.data) as OppaiResp)
          : res.data;
      return { srv, lang, data };
    }),
  );

  const [oppaiSettled, aniSkips, dlSettled] = await Promise.all([
    oppaiPromises,
    aniSkipPromise,
    dlPromise,
  ]);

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
  for (const s of aniSkips) pushSkip(s);

  const rawCandidates: {
    srvLabel: string;
    srvId: string;
    lang: "sub" | "dub";
    srcUrl: string;
    qualityHint: string;
    rawSubs: OppaiResp["subtitles"];
    streamHeaders: Record<string, string>;
  }[] = [];

  for (const r of oppaiSettled) {
    if (r.status !== "fulfilled") continue;
    const { srv, lang, data } = r.value;
    if (!data || data.error || !Array.isArray(data.sources) || data.sources.length === 0) {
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
    const srcUrl = firstSrc.url.startsWith("/")
      ? `https://api.animetsu.site${firstSrc.url}`
      : firstSrc.url;
    const isProxy = srcUrl.includes("api.animetsu.site/proxy");
    const streamHeaders: Record<string, string> = isProxy
      ? {
          "User-Agent": reqHeaders["User-Agent"],
          Accept: "*/*",
          Referer: `${SITE_ORIGIN}/`,
          Origin: SITE_ORIGIN,
        }
      : {
          "User-Agent": reqHeaders["User-Agent"],
          Accept: "*/*",
          ...(data.headers || { Referer: `${SITE_ORIGIN}/` }),
        };

    rawCandidates.push({
      srvLabel: srv.label,
      srvId: srv.id,
      lang,
      srcUrl,
      qualityHint: (firstSrc.quality || "1080").replace(/p$/i, ""),
      rawSubs: data.subtitles,
      streamHeaders,
    });
  }

  // Inspect HLS master playlists in parallel for exact resolution, audio tracks, and estimated ~MB size
  const inspected = await Promise.allSettled(
    rawCandidates.map(async (c) => {
      let topQuality =
        /^\d{3,4}$/.test(c.qualityHint) ? c.qualityHint : "1080";
      let estimatedSize = "";
      let audioLanguages: string[] = [];
      let playlistSubs: TextTracks = [];
      try {
        const pl = await providerContext.axios.get<string>(c.srcUrl, {
          headers: c.streamHeaders,
          timeout: 5000,
          signal,
        });
        const text = String(pl.data || "");
        if (/^\s*#EXTM3U/i.test(text)) {
          const parsed = parseMasterPlaylist(text, c.srcUrl, durSec);
          topQuality = parsed.topQuality;
          estimatedSize = parsed.estimatedSize;
          audioLanguages = parsed.audioLanguages;
          playlistSubs = parsed.subtitles;
        }
      } catch {
        // Keep API-provided URL and quality hint even if probe timed out
      }

      if (audioLanguages.length === 0) {
        audioLanguages = [c.lang === "dub" ? "English (Dub)" : "Japanese (Sub)"];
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
        type: c.srcUrl.includes(".mp4") ? "mp4" : "m3u8",
        quality: preferredQuality !== "auto" ? preferredQuality : topQuality,
        tag: estimatedSize || undefined,
        tags: tags.length > 0 ? tags : undefined,
        subtitles: subs.length > 0 ? subs : undefined,
        headers: c.streamHeaders,
        skip: skips.length > 0 ? skips : undefined,
      };
      return { stream, lang: c.lang, srvId: c.srvId, q: parseInt(topQuality, 10) || 1080 };
    }),
  );

  const streams: Stream[] = [];
  const seenLinks = new Set<string>();

  // If isDownload is active, also resolve direct Pahe/Kwik MP4 downloads when available
  if (isDownload && Array.isArray(dlSettled)) {
    const paheTargets: {
      name: string;
      quality: string;
      audio: string;
      link: string;
    }[] = [];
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
          name: item.name || "Pahe",
          quality: (item.quality || "720").replace(/p$/i, ""),
          audio: item.audio === "dub" ? "English (Dub)" : "Japanese (Sub)",
          link: item.link,
        });
      }
    }

    if (paheTargets.length > 0) {
      const firstKwik = await resolvePaheKwikDownload(
        paheTargets[0].link,
        providerContext,
        signal,
      );
      if (firstKwik?.mp4Url && !seenLinks.has(firstKwik.mp4Url)) {
        seenLinks.add(firstKwik.mp4Url);
        const sz = firstKwik.size ? ` [${firstKwik.size}]` : "";
        streams.push({
          server: `Pahe MP4 Download • ${paheTargets[0].audio} • ${paheTargets[0].quality}p${sz}`,
          link: firstKwik.mp4Url,
          type: "mp4",
          quality: paheTargets[0].quality,
          tag: firstKwik.size || undefined,
          tags: [paheTargets[0].audio, "Direct MP4"],
          headers: firstKwik.headers,
          skip: skips.length > 0 ? skips : undefined,
        });
      }
      if (paheTargets.length > 1) {
        const restKwik = await Promise.allSettled(
          paheTargets.slice(1, 4).map(async (pt) => ({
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
  }

  const hlsItems: { stream: Stream; score: number }[] = [];
  for (const r of inspected) {
    if (r.status !== "fulfilled") continue;
    const { stream, lang, srvId, q } = r.value;
    if (seenLinks.has(stream.link)) continue;
    seenLinks.add(stream.link);
    let score = q;
    if (preferredAudio !== "auto" && lang === preferredAudio) score += 5000;
    if (srvId === "sun") score += 400;
    else if (srvId === "kite") score += 350;
    else if (srvId === "pam") score += 300;
    else if (srvId === "aniyan") score += 250;
    if (preferredQuality !== "auto" && String(q) === preferredQuality) {
      score += 1000;
    }
    hlsItems.push({ stream, score });
  }
  hlsItems.sort((a, b) => b.score - a.score);
  for (const h of hlsItems) streams.push(h.stream);

  return streams;
};
