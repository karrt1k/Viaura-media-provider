import { ProviderContext, SkipInterval, Stream, TextTracks } from "../types";
import {
  decodeBase64,
  decodeBundle,
  extractOrigin,
  fetchIntroDbSkip,
  getBaseUrl,
  getSetting,
  MultiMoviesBundle,
  normalizeUrl,
  parseMasterPlaylist,
  unpackPacker,
} from "./helpers";

const WATCHOUT_RAW =
  "https://raw.githubusercontent.com/Watchout2025/api/refs/heads/main";

interface StreamCandidate {
  hostKey: string;
  hostLabel: string;
  url: string;
  streamType: "m3u8" | "mp4";
  quality: string;
  size: string;
  audioLanguages: string[];
  subtitles: TextTracks;
  headers?: Record<string, string>;
}

function buildServerLabel(
  hostLabel: string,
  audioLanguages: string[],
  quality: string,
  size: string,
  isDownload?: boolean,
): string {
  const dl = isDownload ? " Download" : "";
  const audioPart =
    audioLanguages.length > 1
      ? ` • Multi-Audio (${audioLanguages.slice(0, 3).join(", ")})`
      : audioLanguages.length === 1
        ? ` • ${audioLanguages[0]}`
        : "";
  const qPart = quality ? ` • ${quality}p` : "";
  const sPart = size ? ` [${size}]` : "";
  return `${hostLabel}${dl}${audioPart}${qPart}${sPart}`;
}

async function verifyAndInspectM3u8(
  m3u8Url: string,
  referer: string | undefined,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<ReturnType<typeof parseMasterPlaylist> | null> {
  const { axios, commonHeaders } = providerContext;
  try {
    const headers: Record<string, string> = {
      "User-Agent": commonHeaders["User-Agent"] || "Mozilla/5.0",
      Accept: "*/*",
    };
    if (referer) headers.Referer = referer;
    const res = await axios.get<string>(m3u8Url, {
      headers,
      timeout: 8000,
      signal,
    });
    const text = String(res.data || "");
    if (!/^\s*#EXTM3U/i.test(text)) return null;
    return parseMasterPlaylist(text, m3u8Url, durationSec);
  } catch {
    return null;
  }
}

function parsePackedSubtitles(
  unpacked: string,
  origin: string,
): TextTracks {
  const tracks: TextTracks = [];
  const seen = new Set<string>();
  const re =
    /\{[^}]*file\s*:\s*['"]([^'"]+\.(?:vtt|srt|ttml)[^'"]*)['"][^}]*(?:label\s*:\s*['"]([^'"]*)['"])?[^}]*\}/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(unpacked)) !== null) {
    const rawFile = m[1].trim();
    if (!rawFile || /thumb|sprite/i.test(rawFile)) continue;
    const uri = rawFile.startsWith("http")
      ? rawFile
      : rawFile.startsWith("//")
        ? `https:${rawFile}`
        : `${origin}${rawFile.startsWith("/") ? "" : "/"}${rawFile}`;
    if (seen.has(uri)) continue;
    seen.add(uri);
    const label = (m[2] || "Subtitles").trim();
    tracks.push({
      title: label,
      language: label.slice(0, 8),
      type: uri.includes(".srt")
        ? "application/x-subrip"
        : uri.includes(".ttml")
          ? "application/ttml+xml"
          : "text/vtt",
      uri,
    });
  }
  return tracks;
}

async function resolveEarnVids(
  embedUrl: string,
  referer: string,
  fallbackDuration: number | undefined,
  fallbackSize: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  const { axios, commonHeaders } = providerContext;
  const origin = extractOrigin(embedUrl) || "https://minochinos.com";
  try {
    const res = await axios.get<string>(embedUrl, {
      headers: { ...commonHeaders, Referer: referer },
      timeout: 10000,
      signal,
    });
    const html = String(res.data || "");
    const unpacked = unpackPacker(html);
    if (!unpacked) return [];

    const hls4 = unpacked.match(/["']hls4["']\s*:\s*["']([^"']+)["']/i)?.[1];
    const hls2 = unpacked.match(/["']hls2["']\s*:\s*["']([^"']+)["']/i)?.[1];
    const hls3 = unpacked.match(/["']hls3["']\s*:\s*["']([^"']+)["']/i)?.[1];
    const rawUrl = hls4 || hls2 || hls3 || "";
    if (!rawUrl) return [];

    const masterUrl = rawUrl.startsWith("http")
      ? rawUrl
      : `${origin}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;

    const durMatch = unpacked.match(/duration\s*:\s*["'](\d+(?:\.\d+)?)["']/i);
    const durationSec = durMatch
      ? Math.round(parseFloat(durMatch[1]))
      : fallbackDuration;

    const inspected = await verifyAndInspectM3u8(
      masterUrl,
      `${origin}/`,
      durationSec,
      providerContext,
      signal,
    );
    if (!inspected) {
      if (hls2 && masterUrl !== hls2) {
        const fb = await verifyAndInspectM3u8(
          hls2,
          `${origin}/`,
          durationSec,
          providerContext,
          signal,
        );
        if (fb) {
          return [
            {
              hostKey: "earnvids",
              hostLabel: "EarnVids",
              url: hls2,
              streamType: "m3u8",
              quality: fb.topQuality,
              size: fb.estimatedSize || fallbackSize,
              audioLanguages: fb.audioLanguages,
              subtitles: [...parsePackedSubtitles(unpacked, origin), ...fb.subtitles],
              headers: { Referer: `${origin}/` },
            },
          ];
        }
      }
      // Return extracted masterUrl directly if inspection timed out on slow CDN
      return [
        {
          hostKey: "earnvids",
          hostLabel: "EarnVids",
          url: masterUrl,
          streamType: "m3u8",
          quality: "1080",
          size: fallbackSize,
          audioLanguages: [],
          subtitles: parsePackedSubtitles(unpacked, origin),
          headers: { Referer: `${origin}/` },
        },
      ];
    }

    const subs = [...parsePackedSubtitles(unpacked, origin), ...inspected.subtitles];
    return [
      {
        hostKey: "earnvids",
        hostLabel: "EarnVids",
        url: masterUrl,
        streamType: "m3u8",
        quality: inspected.topQuality,
        size: inspected.estimatedSize || fallbackSize,
        audioLanguages: inspected.audioLanguages,
        subtitles: subs,
        headers: { Referer: `${origin}/` },
      },
    ];
  } catch {
    return [];
  }
}

async function resolveVidara(
  embedUrl: string,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  const { axios, commonHeaders } = providerContext;
  const fcMatch = embedUrl.match(/\/e\/([a-zA-Z0-9_-]+)/);
  if (!fcMatch) return [];
  const filecode = fcMatch[1];
  const origin = extractOrigin(embedUrl) || "https://vidara.to";

  try {
    const res = await axios.post<{
      streaming_url?: string;
      subtitles?: { file_path?: string; language?: string }[];
    }>(
      `${origin}/api/stream`,
      { filecode, device: "desktop" },
      {
        headers: {
          ...commonHeaders,
          "Content-Type": "application/json",
          Origin: origin,
          Referer: embedUrl,
        },
        timeout: 5000,
        signal,
      },
    );
    const data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    const streamUrl = (data?.streaming_url || "").trim();
    if (!streamUrl) return [];

    const inspected = await verifyAndInspectM3u8(
      streamUrl,
      `${origin}/`,
      durationSec,
      providerContext,
      signal,
    );
    if (!inspected) return [];

    const subs: TextTracks = [];
    const seenSub = new Set<string>();
    if (Array.isArray(data?.subtitles)) {
      for (const s of data.subtitles) {
        const uri = (s?.file_path || "").trim();
        if (!uri || seenSub.has(uri)) continue;
        seenSub.add(uri);
        const title = (s.language || "Subtitles").trim();
        subs.push({
          title,
          language: title.slice(0, 8),
          type: uri.includes(".srt") ? "application/x-subrip" : "text/vtt",
          uri,
        });
      }
    }
    for (const s of inspected.subtitles) {
      if (!seenSub.has(s.uri)) subs.push(s);
    }

    return [
      {
        hostKey: "vidara",
        hostLabel: "Vidara",
        url: streamUrl,
        streamType: "m3u8",
        quality: inspected.topQuality,
        size: inspected.estimatedSize,
        audioLanguages: inspected.audioLanguages,
        subtitles: subs,
        headers: { Referer: `${origin}/` },
      },
    ];
  } catch {
    return [];
  }
}

async function resolveWatchout(
  tmdbId: string | undefined,
  season: number | undefined,
  episode: number | undefined,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  if (!tmdbId) return [];
  const { axios } = providerContext;
  const isTv = Boolean(season && episode);
  const candidates: StreamCandidate[] = [];

  const fetchTextSafe = async (u: string): Promise<string> => {
    try {
      const r = await axios.get<string>(u, { timeout: 3500, signal });
      return typeof r.data === "string" ? r.data.trim() : JSON.stringify(r.data);
    } catch {
      return "";
    }
  };

  const [orionRaw, evDomainRaw, hlsRaw] = await Promise.all([
    isTv
      ? fetchTextSafe(`${WATCHOUT_RAW}/orion/tv/${tmdbId}/S${season}.json`)
      : fetchTextSafe(`${WATCHOUT_RAW}/orion/movie/${tmdbId}`),
    fetchTextSafe(`${WATCHOUT_RAW}/evdomain.txt`),
    isTv
      ? fetchTextSafe(`${WATCHOUT_RAW}/hls/tv/${tmdbId}/S${season}.json`)
      : fetchTextSafe(`${WATCHOUT_RAW}/hls/movie/${tmdbId}`),
  ]);

  const extractUrlFromWatchout = (raw: string): string => {
    if (!raw) return "";
    if (isTv) {
      try {
        const j = JSON.parse(raw) as Record<string, string>;
        return String(j[String(episode)] || "").trim();
      } catch {
        return "";
      }
    }
    return raw.trim();
  };

  const orionUrl = extractUrlFromWatchout(orionRaw);
  if (orionUrl && /^https?:\/\//i.test(orionUrl) && !orionUrl.includes("#")) {
    const ref = /rousav\.tech/i.test(orionUrl) ? undefined : "https://vidout.pages.dev/";
    const inspected = await verifyAndInspectM3u8(
      orionUrl,
      ref,
      durationSec,
      providerContext,
      signal,
    );
    if (inspected) {
      candidates.push({
        hostKey: "orion",
        hostLabel: "Orion",
        url: orionUrl,
        streamType: "m3u8",
        quality: inspected.topQuality,
        size: inspected.estimatedSize,
        audioLanguages: inspected.audioLanguages,
        subtitles: inspected.subtitles,
      });
    }
  }

  let hlsUrl = extractUrlFromWatchout(hlsRaw);
  if (hlsUrl && /^https?:\/\//i.test(hlsUrl) && !hlsUrl.includes("#")) {
    if (hlsUrl.includes("/hls3/") && /^https:\/\//i.test(evDomainRaw)) {
      const evOrigin = extractOrigin(evDomainRaw);
      if (evOrigin) {
        hlsUrl = hlsUrl.replace(/^https?:\/\/[^/]+/, evOrigin);
      }
    }
    const inspected = await verifyAndInspectM3u8(
      hlsUrl,
      "https://vidout.pages.dev/",
      durationSec,
      providerContext,
      signal,
    );
    if (inspected) {
      candidates.push({
        hostKey: "vidout",
        hostLabel: "Vidout",
        url: hlsUrl,
        streamType: "m3u8",
        quality: inspected.topQuality,
        size: inspected.estimatedSize,
        audioLanguages: inspected.audioLanguages,
        subtitles: inspected.subtitles,
        headers: { Referer: "https://vidout.pages.dev/" },
      });
    }
  }

  return candidates;
}

function extractJsonArrayAfter(text: string, keyRegex: RegExp): string | null {
  const m = keyRegex.exec(text);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === "[") depth++;
      else if (ch === "]") {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function fetchImdbFromHdplay4u(
  hdplay4uUrl: string | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string> {
  if (!hdplay4uUrl) return "";
  try {
    const res = await providerContext.axios.get<string>(hdplay4uUrl, {
      headers: {
        ...providerContext.commonHeaders,
        Referer: "https://m1.multimovies.bar/",
      },
      timeout: 4500,
      signal,
    });
    const html = String(res.data || "");
    return (
      html.match(/"imdb_id"\s*:\s*"(tt\d{5,12})"/i)?.[1] ||
      html.match(/\b(tt\d{5,12})\b/)?.[1] ||
      ""
    );
  } catch {
    return "";
  }
}

async function resolveInsertUnit(
  imdbId: string | undefined,
  tmdbId: string | undefined,
  hdplay4uUrl: string | undefined,
  season: number | undefined,
  episode: number | undefined,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  let resolvedImdb = imdbId || "";
  if (!resolvedImdb && hdplay4uUrl) {
    resolvedImdb = await fetchImdbFromHdplay4u(
      hdplay4uUrl,
      providerContext,
      signal,
    );
  }
  const endpoint = resolvedImdb
    ? `https://api.insertunit.ws/embed/imdb/${encodeURIComponent(resolvedImdb)}`
    : tmdbId
      ? `https://api.insertunit.ws/embed/tmdb/${encodeURIComponent(tmdbId)}`
      : "";
  if (!endpoint) return [];

  const { axios, commonHeaders } = providerContext;
  try {
    const res = await axios.get<string>(endpoint, {
      headers: { ...commonHeaders, Referer: "https://streams.theneozen.com/" },
      timeout: 4500,
      signal,
    });
    const html = String(res.data || "");

    let hlsUrl = "";
    const subs: TextTracks = [];

    if (season && episode) {
      const seasonsJson = extractJsonArrayAfter(html, /seasons\s*:\s*\[/i);
      if (seasonsJson) {
        try {
          const seasonsArr = JSON.parse(seasonsJson) as {
            season?: number;
            episodes?: {
              episode?: string | number;
              hls?: string;
              cc?: { url?: string; name?: string }[];
            }[];
          }[];
          const sObj = seasonsArr.find((s) => Number(s.season) === season);
          const epObj = sObj?.episodes?.find(
            (e) => parseInt(String(e.episode || "0"), 10) === episode,
          );
          if (epObj?.hls) hlsUrl = epObj.hls;
          if (Array.isArray(epObj?.cc)) {
            for (const c of epObj.cc) {
              if (!c?.url) continue;
              subs.push({
                title: c.name || "Subtitles",
                language: (c.name || "en").slice(0, 8),
                type: c.url.includes(".srt") ? "application/x-subrip" : "text/vtt",
                uri: c.url,
              });
            }
          }
        } catch {
          // Fall through to regex fallback
        }
      }
    } else {
      const hlsM = html.match(/hls\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i);
      if (hlsM) hlsUrl = hlsM[1];
    }

    if (!hlsUrl) return [];

    const inspected = await verifyAndInspectM3u8(
      hlsUrl,
      "https://api.insertunit.ws/",
      durationSec,
      providerContext,
      signal,
    );
    if (!inspected) return [];

    return [
      {
        hostKey: "insertunit",
        hostLabel: "InsertUnit",
        url: hlsUrl,
        streamType: "m3u8",
        quality: inspected.topQuality,
        size: inspected.estimatedSize,
        audioLanguages: inspected.audioLanguages,
        subtitles: [...subs, ...inspected.subtitles],
        headers: { Referer: "https://api.insertunit.ws/" },
      },
    ];
  } catch {
    return [];
  }
}

async function resolveStreamHgCode(
  code: string,
  referer: string,
  durationSec: number | undefined,
  fallbackSize: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  const cleanCode = code.trim();
  if (!cleanCode) return [];
  const mirrors = [
    `https://minochinos.com/embed/${cleanCode}`,
    `https://dhcplay.com/e/${cleanCode}`,
    `https://hanerix.com/e/${cleanCode}`,
  ];
  for (const mUrl of mirrors) {
    const out = await resolveEarnVids(
      mUrl,
      referer,
      durationSec,
      fallbackSize,
      providerContext,
      signal,
    );
    if (out.length > 0) return out;
  }
  return [];
}

async function resolveTheNeozen(
  theneozenUrl: string,
  pageUrl: string,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<StreamCandidate[]> {
  if (!theneozenUrl) return [];
  const { axios, commonHeaders } = providerContext;
  try {
    const pageRes = await axios.get<string>(theneozenUrl, {
      headers: { ...commonHeaders, Referer: pageUrl },
      timeout: 7000,
      signal,
    });
    const html = String(pageRes.data || "");
    const finalId = html.match(/let\s+FinalID\s*=\s*"([^"]+)"/)?.[1];
    const idType = html.match(/let\s+idType\s*=\s*"([^"]+)"/)?.[1] || "imdbid";
    const myKey = html.match(/let\s+myKey\s*=\s*"([^"]+)"/)?.[1];
    const apiBase =
      html.match(/let\s+api_url\s*=\s*"([^"]+)"/)?.[1] ||
      "https://streams.theneozen.com";
    const playerBase =
      html.match(/let\s+player_base\s*=\s*"([^"]+)"/)?.[1] ||
      "https://pro.theneozen.com";
    if (!finalId || !myKey) return [];

    const apiRes = await axios.get<{
      success?: boolean;
      data?: { filename?: string; fileslug?: string; fsize?: string }[];
    }>(
      `${apiBase}/mymovieapi?${encodeURIComponent(idType)}=${encodeURIComponent(finalId)}&key=${encodeURIComponent(myKey)}`,
      {
        headers: { ...commonHeaders, Referer: theneozenUrl },
        timeout: 6500,
        signal,
      },
    );
    const apiJson =
      typeof apiRes.data === "string" ? JSON.parse(apiRes.data) : apiRes.data;
    const item = apiJson?.data?.[0];
    const slug = item?.fileslug;
    if (!slug) return [];

    const helperRes = await axios.post<{
      mresult?: string;
    }>(
      `${playerBase}/embedhelper2.php`,
      `sid=${encodeURIComponent(slug)}&UserFavSite=&currentDomain=${encodeURIComponent(JSON.stringify([extractOrigin(theneozenUrl).replace(/^https?:\/\//, ""), extractOrigin(playerBase).replace(/^https?:\/\//, "")]))}`,
      {
        headers: {
          ...commonHeaders,
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Origin: playerBase,
          Referer: `${playerBase}/evid/${slug}`,
        },
        timeout: 7000,
        signal,
      },
    );
    const helperJson =
      typeof helperRes.data === "string"
        ? JSON.parse(helperRes.data)
        : helperRes.data;
    if (!helperJson?.mresult) return [];

    const decoded = JSON.parse(decodeBase64(helperJson.mresult)) as Record<
      string,
      string
    >;
    const code = decoded.smwh || Object.values(decoded).find(Boolean) || "";
    if (!code) return [];
    return resolveStreamHgCode(
      code,
      `${playerBase}/evid/${slug}`,
      durationSec,
      item?.fsize || "",
      providerContext,
      signal,
    );
  } catch {
    return [];
  }
}

async function resolveModiplayBundle(
  modiplayUrl: string,
  pageUrl: string,
  durationSec: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<{ streams: StreamCandidate[]; imdbId?: string }> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const origin = extractOrigin(modiplayUrl) || "https://rozgarlelo.modiplay.xyz";
  try {
    const res = await axios.get<string>(modiplayUrl, {
      headers: { ...commonHeaders, Referer: pageUrl },
      timeout: 9000,
      signal,
    });
    const $ = cheerio.load(res.data);

    let earnvidsUrl = "";
    let vidaraUrl = "";
    let streamhgCode = "";
    let discoveredImdb = "";
    $(".srv-item[data-url]").each((_, el) => {
      const plat = ($(el).attr("data-platform") || "").toLowerCase();
      const dUrl = ($(el).attr("data-url") || "").trim();
      const dCode = ($(el).attr("data-code") || "").trim();
      if (!discoveredImdb) {
        const im = dCode.match(/\b(tt\d{5,12})\b/) || dUrl.match(/\b(tt\d{5,12})\b/);
        if (im) discoveredImdb = im[1];
      }
      if (!dUrl) return;
      if ((plat === "earnvids" || /minochinos\./i.test(dUrl)) && !earnvidsUrl) {
        earnvidsUrl = dUrl;
      } else if ((plat === "vidara" || /vidara\./i.test(dUrl)) && !vidaraUrl) {
        vidaraUrl = dUrl;
      } else if (
        (plat === "streamhg" || /multimoviesshg\.com\/e\//i.test(dUrl)) &&
        !streamhgCode
      ) {
        const cm = dUrl.match(/\/e\/([a-zA-Z0-9_-]+)/);
        if (cm?.[1]) streamhgCode = cm[1];
      }
    });

    // Optional size hint from StreamHG download page (/f/...) only if durationSec is missing
    let sizeHint = "";
    const dlHref = $("a.dl-btn[href]").first().attr("href") || "";
    const dlTask = (async () => {
      if (!dlHref || (durationSec && durationSec > 60)) return;
      try {
        const dlPageUrl = dlHref.startsWith("http") ? dlHref : `${origin}${dlHref}`;
        const dlRes = await axios.get<string>(dlPageUrl, {
          headers: { ...commonHeaders, Referer: modiplayUrl },
          timeout: 3500,
          signal,
        });
        const $dl = cheerio.load(dlRes.data);
        const hgUrl = $dl('a[href*="hanerix.com"], a[href*="/f/"]').first().attr("href") || "";
        if (!hgUrl) return;
        const hgRes = await axios.get<string>(hgUrl, {
          headers: { ...commonHeaders, Referer: dlPageUrl },
          timeout: 3500,
          signal,
        });
        const sizeM = String(hgRes.data || "").match(/1920x1080[\s\S]{0,80}?(\d+(?:\.\d+)?\s*(?:MB|GB))/i);
        if (sizeM) sizeHint = sizeM[1].replace(/\s+/g, " ").trim();
      } catch {
        // Optional size hint
      }
    })();

    const [, evRes, vidRes] = await Promise.all([
      dlTask,
      earnvidsUrl
        ? resolveEarnVids(earnvidsUrl, modiplayUrl, durationSec, sizeHint, providerContext, signal)
        : streamhgCode
          ? resolveStreamHgCode(streamhgCode, modiplayUrl, durationSec, sizeHint, providerContext, signal)
          : Promise.resolve([]),
      vidaraUrl
        ? resolveVidara(vidaraUrl, durationSec, providerContext, signal)
        : Promise.resolve([]),
    ]);

    const out = [...evRes, ...vidRes];
    if (sizeHint) {
      for (const c of out) {
        if (!c.size) c.size = sizeHint;
      }
    }
    return { streams: out, imdbId: discoveredImdb || undefined };
  } catch {
    return { streams: [] };
  }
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
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);

  const [preferredQuality, preferredAudio, preferredHost, autoSubtitles] =
    await Promise.all([
      getSetting<string>(providerContext, "preferredQuality", "auto"),
      getSetting<string>(providerContext, "preferredAudio", "auto"),
      getSetting<string>(providerContext, "preferredHost", "auto"),
      getSetting<boolean>(providerContext, "autoSubtitles", true),
    ]);

  let bundle: MultiMoviesBundle | null = decodeBundle(link);
  if (!bundle) {
    const pageUrl = normalizeUrl(link, baseUrl);
    const res = await axios.get<string>(pageUrl, {
      headers: { ...commonHeaders, Referer: `${baseUrl}/` },
      signal,
    });
    const html = String(res.data || "");
    const $ = cheerio.load(html);
    const servers: { name: string; url: string }[] = [];
    $("#playerServerGrid button.server-chip[data-url]").each((_, el) => {
      const sUrl = ($(el).attr("data-url") || "").trim();
      const sName = $(el).find(".server-name").text().trim();
      if (sUrl) servers.push({ name: sName || "Server", url: sUrl });
    });

    let imdbId = "";
    let tmdbId = "";
    for (const srv of servers) {
      if (!imdbId) imdbId = srv.url.match(/\b(tt\d{5,12})\b/)?.[1] || "";
      if (!tmdbId) {
        tmdbId =
          srv.url.match(/\/embed\/tmdb\/(?:movie|tv)\?id=(\d+)/i)?.[1] ||
          srv.url.match(/\/tmdb-(?:tv|movie)-(\d+)\b/i)?.[1] ||
          srv.url.match(/\/(?:movie|tv)\/(\d+)(?:[/?]|$)/i)?.[1] ||
          "";
      }
    }
    const seM = pageUrl.match(/\/season\/(\d+)\/episode\/(\d+)/i);
    const rtM = $(".cinejoy-spec-box, .cinejoy-ep-badge-time, body")
      .text()
      .match(/\b(\d{2,3})\s*m(?:in)?\b/i);

    bundle = {
      pageUrl,
      title: $("title").first().text().trim(),
      imdbId: imdbId || undefined,
      tmdbId: tmdbId || undefined,
      durationSec: rtM ? parseInt(rtM[1], 10) * 60 : undefined,
      season: seM ? parseInt(seM[1], 10) : undefined,
      episode: seM ? parseInt(seM[2], 10) : undefined,
      servers,
    };
  }

  const modiplayUrl =
    bundle.servers.find((s) => /modiplay\.xyz/i.test(s.url))?.url || "";
  const theneozenUrl =
    bundle.servers.find((s) => /theneozen\.com/i.test(s.url))?.url || "";
  const hdplay4uUrl =
    bundle.servers.find((s) => /hdplay4u\./i.test(s.url))?.url || "";
  const isTv = Boolean(bundle.season && bundle.episode);

  const [modiplayRes, neozenRes, watchoutRes, insertUnitRes, skipIntervals] =
    await Promise.allSettled([
      modiplayUrl
        ? resolveModiplayBundle(
            modiplayUrl,
            bundle.pageUrl,
            bundle.durationSec,
            providerContext,
            signal,
          )
        : Promise.resolve({
            streams: [] as StreamCandidate[],
            imdbId: undefined as string | undefined,
          }),
      theneozenUrl
        ? resolveTheNeozen(
            theneozenUrl,
            bundle.pageUrl,
            bundle.durationSec,
            providerContext,
            signal,
          )
        : Promise.resolve([] as StreamCandidate[]),
      resolveWatchout(
        bundle.tmdbId,
        bundle.season,
        bundle.episode,
        bundle.durationSec,
        providerContext,
        signal,
      ),
      resolveInsertUnit(
        bundle.imdbId,
        bundle.tmdbId,
        hdplay4uUrl,
        bundle.season,
        bundle.episode,
        bundle.durationSec,
        providerContext,
        signal,
      ),
      fetchIntroDbSkip(
        bundle.tmdbId,
        isTv ? "tv" : "movie",
        bundle.season,
        bundle.episode,
        providerContext,
        signal,
        bundle.imdbId,
      ),
    ]);

  const candidates: StreamCandidate[] = [];
  if (modiplayRes.status === "fulfilled") {
    candidates.push(...modiplayRes.value.streams);
  }
  for (const r of [neozenRes, watchoutRes, insertUnitRes]) {
    if (r.status === "fulfilled") candidates.push(...r.value);
  }

  let skips: SkipInterval[] =
    skipIntervals.status === "fulfilled" ? skipIntervals.value : [];
  if (
    skips.length === 0 &&
    !bundle.imdbId &&
    modiplayRes.status === "fulfilled" &&
    modiplayRes.value.imdbId
  ) {
    skips = await fetchIntroDbSkip(
      undefined,
      isTv ? "tv" : "movie",
      bundle.season,
      bundle.episode,
      providerContext,
      signal,
      modiplayRes.value.imdbId,
    );
  }

  const deduped: StreamCandidate[] = [];
  const seenUrl = new Set<string>();
  for (const c of candidates) {
    if (!c.url || seenUrl.has(c.url)) continue;
    seenUrl.add(c.url);
    deduped.push(c);
  }

  const scoreCandidate = (c: StreamCandidate): number => {
    let score = 0;
    if (preferredHost !== "auto" && c.hostKey === preferredHost) score += 200;
    if (c.hostKey === "earnvids") score += 40;
    else if (c.hostKey === "orion") score += 35;
    else if (c.hostKey === "vidara") score += 30;
    else if (c.hostKey === "vidout") score += 20;
    else if (c.hostKey === "insertunit") score += 10;

    if (c.audioLanguages.length > 1) score += 25;
    if (
      preferredAudio !== "auto" &&
      c.audioLanguages.some((l) => l.toLowerCase() === preferredAudio.toLowerCase())
    ) {
      score += 120;
    }
    if (preferredQuality !== "auto" && c.quality === preferredQuality) {
      score += 80;
    }
    score += parseInt(c.quality || "0", 10) / 100;
    return score;
  };

  deduped.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

  return deduped.map((c) => {
    const tags: string[] = [];
    if (c.audioLanguages.length > 1) tags.push("Multi-Audio");
    for (const l of c.audioLanguages) {
      if (!tags.includes(l)) tags.push(l);
    }
    const stream: Stream = {
      server: buildServerLabel(
        c.hostLabel,
        c.audioLanguages,
        c.quality,
        c.size,
        isDownload,
      ),
      link: c.url,
      type: c.streamType,
      quality: c.quality,
      tag: c.size || (c.audioLanguages.length > 1 ? "Multi-Audio" : undefined),
      tags: tags.length > 0 ? tags : undefined,
      subtitles: autoSubtitles && c.subtitles.length > 0 ? c.subtitles : undefined,
      headers: c.headers,
      skip: skips.length > 0 ? skips : undefined,
    };
    return stream;
  });
};
