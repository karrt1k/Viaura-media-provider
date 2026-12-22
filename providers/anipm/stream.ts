import { ProviderContext, SkipInterval, Stream, TextTracks } from "../types";
import {
  BETA_ORIGIN,
  decodeRef,
  fetchAniPmJson,
  fetchAniSkipIntervals,
  fetchBetaHlsWithWaf,
  fetchSettlarStreamWithWaf,
  formatBytes,
  getSetting,
  loadBetaLibrary,
  normalizeLibTitle,
  padEp,
  parseMasterPlaylist,
  resolvePlaylistUrl,
  slugifyTitle,
} from "./helpers";

interface AniPmPackagesResp {
  episodes?: Record<
    string,
    {
      master?: string;
      subMaster?: string;
      dubMaster?: string;
      sub?: boolean;
      dub?: boolean;
    }
  >;
}

interface BetaServerResp {
  available?: boolean;
  origin?: string;
  path?: string;
  episodes?: number[];
}

interface QualitiesResp {
  rungs?: { height: number; bitrate: number }[];
}

interface SkipResp {
  op?: { start?: number; end?: number };
  ed?: { start?: number; end?: number };
}

interface PlaybackBootstrapResp {
  settlarSelection?: string;
  skip?: {
    op?: { start?: number; end?: number };
    ed?: { start?: number; end?: number };
    dur?: number;
  };
}

interface SettlarSessionResp {
  embedUrl?: string;
}

async function resolveBetaFolder(
  anilistId: number,
  malId: number,
  title: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ folder: string; foundInLibrary: boolean }> {
  const { kvStore } = providerContext;
  const cacheKey = `anipm_folder_${anilistId || malId}`;
  const cached = await getSetting<string>(providerContext, cacheKey, "");
  if (cached) return { folder: cached, foundInLibrary: true };

  const lib = await loadBetaLibrary(providerContext, signal);
  if (lib) {
    const folder =
      (anilistId ? lib.byId.get(anilistId) : undefined) ||
      (malId ? lib.byMal.get(malId) : undefined) ||
      (title ? lib.byTitle.get(normalizeLibTitle(title)) : undefined);
    if (folder) {
      if (kvStore) kvStore.set(cacheKey, folder).catch(() => {});
      return { folder, foundInLibrary: true };
    }
  }
  const slug = slugifyTitle(title || "anime");
  return { folder: `${anilistId}-${slug}-v2`, foundInLibrary: false };
}

async function unwrapHlsSubtitles(
  tracks: TextTracks,
  headers: Record<string, string>,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<TextTracks> {
  if (!tracks.length) return [];
  const resolved = await Promise.allSettled(
    tracks.map(async (t) => {
      if (!/\.m3u8(?:\?|$)/i.test(t.uri)) return t;
      const res = await providerContext.axios.get<string>(t.uri, {
        headers,
        timeout: 4000,
        signal,
      });
      const lines = String(res.data || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      const vttLine = lines.find((l) => /\.(?:vtt|srt|ttml)(?:\?|$)/i.test(l));
      if (!vttLine) return null;
      const abs = resolvePlaylistUrl(t.uri, vttLine);
      return {
        ...t,
        type: abs.includes(".srt")
          ? ("application/x-subrip" as const)
          : abs.includes(".ttml")
            ? ("application/ttml+xml" as const)
            : ("text/vtt" as const),
        uri: abs,
      };
    }),
  );
  const out: TextTracks = [];
  for (const r of resolved) {
    if (r.status === "fulfilled" && r.value) out.push(r.value);
  }
  return out;
}

function buildServerTitle(
  prefix: string,
  audioLanguages: string[],
  quality: string,
  size: string,
  isDownload?: boolean,
): string {
  const dl = isDownload ? " Download" : "";
  const audioPart =
    audioLanguages.length > 0
      ? ` • ${audioLanguages.join(" + ")}`
      : " • Sub / Dub";
  const qPart = quality ? ` • ${quality}p` : "";
  const sPart = size ? ` [${size}]` : "";
  return `${prefix}${dl}${audioPart}${qPart}${sPart}`;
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
  const anilistId = ref.anilistId || (ref.source === "anilist" ? ref.id : 0);
  const malId = ref.malId || anilistId;
  const langParam = preferredAudio === "dub" ? "dub" : "sub";

  const [pkgRes, betaMetaRes, qualRes, skipRes, bootRes, aniSkipRes] =
    await Promise.allSettled([
      anilistId
        ? fetchAniPmJson<AniPmPackagesResp>(
            `/api/anime/anipm-server/_packages?anilistId=${anilistId}`,
            providerContext,
            signal,
          )
        : Promise.resolve(null),
      anilistId
        ? fetchAniPmJson<BetaServerResp>(
            `/api/anime/beta-server/${anilistId}`,
            providerContext,
            signal,
          )
        : Promise.resolve(null),
      anilistId
        ? fetchAniPmJson<QualitiesResp>(
            `/api/anime/beta-server/${anilistId}/qualities?ep=${ep}`,
            providerContext,
            signal,
          )
        : Promise.resolve(null),
      malId
        ? fetchAniPmJson<SkipResp>(
            `/api/anime/skip?malId=${malId}&ep=${ep}&dur=${durSec}${anilistId ? `&anilistId=${anilistId}` : ""}&lang=${langParam}`,
            providerContext,
            signal,
          )
        : Promise.resolve(null),
      fetchAniPmJson<PlaybackBootstrapResp>(
        `/api/anime/playback-bootstrap/${ref.source}/${ref.id}?ep=${ep}&lang=${langParam}`,
        providerContext,
        signal,
      ),
      malId
        ? fetchAniSkipIntervals(malId, ep, durSec, providerContext, signal)
        : Promise.resolve([]),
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
  const skipData =
    (skipRes.status === "fulfilled" && skipRes.value?.data) ||
    (bootRes.status === "fulfilled" && bootRes.value?.data?.skip) ||
    null;
  if (skipData?.op?.end && skipData.op.end > (skipData.op.start || 0)) {
    pushSkip({
      title: "Intro",
      from: Math.round(skipData.op.start || 0),
      to: Math.round(skipData.op.end),
    });
  }
  if (skipData?.ed?.end && skipData.ed.end > (skipData.ed.start || 0)) {
    pushSkip({
      title: "Outro",
      from: Math.round(skipData.ed.start || 0),
      to: Math.round(skipData.ed.end),
    });
  }
  if (aniSkipRes.status === "fulfilled" && Array.isArray(aniSkipRes.value)) {
    for (const s of aniSkipRes.value) pushSkip(s);
  }

  const rungs =
    qualRes.status === "fulfilled" && Array.isArray(qualRes.value?.data?.rungs)
      ? qualRes.value.data.rungs
      : [];
  const topRung = rungs[0];
  const rungEstimatedSize =
    topRung?.bitrate && durSec
      ? `~${formatBytes((topRung.bitrate * durSec) / 8)}`
      : "";

  const streams: Stream[] = [];

  // 1. Direct AniPM native HLS if available for this episode
  if (pkgRes.status === "fulfilled" && pkgRes.value?.data?.episodes) {
    const epPkg = pkgRes.value.data.episodes[String(ep)];
    const pkgBase = pkgRes.value.baseUrl;
    const masterRel =
      preferredAudio === "dub"
        ? epPkg?.dubMaster || epPkg?.master
        : epPkg?.subMaster || epPkg?.master;

    if (masterRel) {
      const m3u8Url = masterRel.startsWith("http")
        ? masterRel
        : `${pkgBase}${masterRel.startsWith("/") ? "" : "/"}${masterRel}`;
      try {
        const plRes = await providerContext.axios.get<string>(m3u8Url, {
          headers: {
            "User-Agent":
              providerContext.commonHeaders["User-Agent"] || "Mozilla/5.0",
            Referer: `${pkgBase}/`,
          },
          timeout: 5500,
          signal,
        });
        const text = String(plRes.data || "");
        if (/^\s*#EXTM3U/i.test(text)) {
          const parsed = parseMasterPlaylist(text, m3u8Url, durSec);
          const size = parsed.estimatedSize || rungEstimatedSize;
          const tags = [...parsed.audioLanguages];
          if (parsed.audioLanguages.length > 1) tags.unshift("Multi-Audio");
          streams.push({
            server: buildServerTitle(
              "AniPM Direct",
              parsed.audioLanguages,
              parsed.topQuality,
              size,
              isDownload,
            ),
            link: m3u8Url,
            type: "m3u8",
            quality: parsed.topQuality,
            tag: size || undefined,
            tags: tags.length > 0 ? tags : undefined,
            subtitles:
              autoSubtitles && parsed.subtitles.length > 0
                ? parsed.subtitles
                : undefined,
            headers: { Referer: `${pkgBase}/` },
            skip: skips.length > 0 ? skips : undefined,
          });
        }
      } catch {
        // Fall through to Beta server
      }
    }
  }

  // 2. Beta CNO server (requires Cloudflare cf_clearance via openWebView on first run)
  const betaMeta =
    betaMetaRes.status === "fulfilled" ? betaMetaRes.value?.data : null;
  const betaHasEp =
    betaMeta?.available &&
    (!Array.isArray(betaMeta.episodes) || betaMeta.episodes.includes(ep));

  if (anilistId || malId) {
    const { folder, foundInLibrary } = await resolveBetaFolder(
      anilistId,
      malId,
      ref.title || "",
      providerContext,
      signal,
    );
    if (foundInLibrary || betaHasEp) {
      const betaOrigin = (betaMeta?.origin || BETA_ORIGIN).replace(/\/+$/, "");
      const hlsUrl = `${betaOrigin}/hls/${folder}/E${padEp(ep)}/master.m3u8`;
      const watchPath =
        betaMeta?.path ||
        `/watch/${slugifyTitle(ref.title || "anime")}-${anilistId}`;
      const watchUrl = `${betaOrigin}${watchPath}/${ep}`;

      const hlsResult = await fetchBetaHlsWithWaf(
        hlsUrl,
        watchUrl,
        providerContext,
        signal,
      );

      if (hlsResult) {
        const parsed = parseMasterPlaylist(hlsResult.text, hlsUrl, durSec);
        const size = parsed.estimatedSize || rungEstimatedSize;
        const tags = [...parsed.audioLanguages];
        if (parsed.audioLanguages.length > 1) tags.unshift("Multi-Audio");
        const subtitles = autoSubtitles
          ? await unwrapHlsSubtitles(
              parsed.subtitles,
              hlsResult.headers,
              providerContext,
              signal,
            )
          : [];
        streams.push({
          server: buildServerTitle(
            "Beta CNO",
            parsed.audioLanguages,
            parsed.topQuality,
            size,
            isDownload,
          ),
          link: hlsUrl,
          type: "m3u8",
          quality:
            preferredQuality !== "auto" ? preferredQuality : parsed.topQuality,
          tag: size || undefined,
          tags: tags.length > 0 ? tags : undefined,
          subtitles: subtitles.length > 0 ? subtitles : undefined,
          headers: hlsResult.headers,
          skip: skips.length > 0 ? skips : undefined,
        });
      }
    }
  }

  // 3. Settlar fallback for titles/movies/specials not hosted on Beta CNO
  const settlarSelection =
    bootRes.status === "fulfilled"
      ? bootRes.value?.data?.settlarSelection
      : undefined;
  if (streams.length === 0 && settlarSelection) {
    try {
      const sessRes = await fetchAniPmJson<SettlarSessionResp>(
        `/api/anime/settlar/session?selection=${encodeURIComponent(settlarSelection)}&provider=anipm&ep=${ep}&channel=${langParam}&telemetry=0`,
        providerContext,
        signal,
      );
      const embedUrl = sessRes.data?.embedUrl;
      if (embedUrl) {
        const settlarData = await fetchSettlarStreamWithWaf(
          embedUrl,
          providerContext,
          signal,
        );
        if (settlarData?.master) {
          for (const s of settlarData.skips) pushSkip(s);
          let topQuality = "1080";
          let size = rungEstimatedSize;
          let audioLanguages: string[] =
            langParam === "dub" ? ["English"] : ["Japanese"];
          const subs: TextTracks = autoSubtitles
            ? settlarData.tracks.map((t) => ({
                title: t.label || "Subtitles",
                language: t.lang || "en",
                type: t.url.includes(".srt")
                  ? ("application/x-subrip" as const)
                  : ("text/vtt" as const),
                uri: t.url,
              }))
            : [];
          try {
            const mRes = await providerContext.axios.get<string>(
              settlarData.master,
              {
                headers: settlarData.headers,
                timeout: 5000,
                signal,
              },
            );
            const mText = String(mRes.data || "");
            if (/^\s*#EXTM3U/i.test(mText)) {
              const parsed = parseMasterPlaylist(
                mText,
                settlarData.master,
                durSec,
              );
              topQuality = parsed.topQuality;
              if (parsed.estimatedSize) size = parsed.estimatedSize;
              if (parsed.audioLanguages.length > 0) {
                audioLanguages = parsed.audioLanguages;
              }
              if (autoSubtitles) {
                const extraSubs = await unwrapHlsSubtitles(
                  parsed.subtitles,
                  settlarData.headers,
                  providerContext,
                  signal,
                );
                const seenUri = new Set(subs.map((x) => x.uri));
                for (const x of extraSubs) {
                  if (!seenUri.has(x.uri)) subs.push(x);
                }
              }
            }
          } catch {
            // Keep extracted master playlist URL directly
          }
          const tags = [...audioLanguages];
          if (audioLanguages.length > 1) tags.unshift("Multi-Audio");
          streams.push({
            server: buildServerTitle(
              "Settlar Direct",
              audioLanguages,
              topQuality,
              size,
              isDownload,
            ),
            link: settlarData.master,
            type: "m3u8",
            quality:
              preferredQuality !== "auto" ? preferredQuality : topQuality,
            tag: size || undefined,
            tags: tags.length > 0 ? tags : undefined,
            subtitles: subs.length > 0 ? subs : undefined,
            headers: settlarData.headers,
            skip: skips.length > 0 ? skips : undefined,
          });
        }
      }
    } catch {
      // Settlar fallback unavailable
    }
  }

  return streams;
};
