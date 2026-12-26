import { ProviderContext, SkipInterval, Stream } from "../types";
import {
  decodeBase64,
  decodeBundle,
  DEFAULT_ALLOWED_RESOLUTIONS,
  extractOrigin,
  fetchIntroDbSkipByImdb,
  formatBytes,
  getSetting,
  ModQualityArchive,
  normalizeUrl,
  resolveThenaukriadda,
} from "./helpers";

function makeServerName(
  prefix: string,
  audioHint: string,
  qualityLabel: string,
  size: string,
  isDownload?: boolean,
): string {
  const audioPart = audioHint ? ` • ${audioHint}` : "";
  const sizePart = size ? ` [${size}]` : "";
  const dlPart = isDownload ? " Download" : "";
  return `${prefix}${dlPart}${audioPart} • ${qualityLabel}${sizePart}`;
}

async function resolveDriveSeedUrl(
  driveSeedUrl: string,
  qa: ModQualityArchive,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  try {
    let curUrl = driveSeedUrl;
    const r1 = await axios.get<string>(curUrl, {
      headers: { "User-Agent": ua, Referer: "https://en.thenaukriadda.in/" },
      timeout: 14000,
      signal,
    });
    const h1 = String(r1.data || "");
    const origin1 = extractOrigin(curUrl) || "https://driveseed.org";
    const redirM = h1.match(/window\.location\.replace\s*\(\s*['"]([^'"]+)['"]\s*\)/i);
    if (redirM?.[1]) {
      curUrl = normalizeUrl(redirM[1].replace(/\\\//g, "/"), origin1);
    }

    const r2 =
      curUrl === driveSeedUrl
        ? r1
        : await axios.get<string>(curUrl, {
            headers: { "User-Agent": ua, Referer: driveSeedUrl },
            timeout: 14000,
            signal,
          });
    const html2 = String(r2.data || "");
    const origin2 = extractOrigin(curUrl) || origin1;
    const $2 = cheerio.load(html2);

    const sizeText =
      html2.match(/Size\s*:?\s*(\d+(?:\.\d+)?\s*(?:MB|GB))/i)?.[1] || qa.size;
    const audio = qa.audioHint || "";
    const out: Stream[] = [];
    const seen = new Set<string>();

    const pushStream = (prefix: string, link: string, rankHint?: number) => {
      if (!link || !/^https?:\/\//i.test(link) || seen.has(link)) return;
      if (/\.zip(?:$|\?)|\.rar(?:$|\?)/i.test(link)) return;
      seen.add(link);
      void rankHint;
      out.push({
        server: makeServerName(prefix, audio, qa.qualityLabel, sizeText, isDownload),
        link,
        type: /\.mp4(?:$|\?)/i.test(link) ? "mp4" : "mkv",
        quality: qa.quality,
        tag: sizeText || undefined,
      });
    };

    let zfileUrl = "";
    let wfileUrl = "";

    $2("a[href]").each((_, el) => {
      const a = $2(el);
      const href = (a.attr("href") || "").trim();
      const txt = a.text().replace(/\s+/g, " ").trim();
      if (!href || href.startsWith("#") || /login|register|telegram|seedtg|t\.me|about|privacy|terms|copyright|contact/i.test(href)) {
        return;
      }
      if (/\/zfile\//i.test(href)) {
        zfileUrl = normalizeUrl(href, origin2);
      } else if (/\/wfile\//i.test(href)) {
        wfileUrl = normalizeUrl(href, origin2);
      } else if (/r2\.dev|cloudflarestorage\.com|workers\.dev|pixeldrain\./i.test(href)) {
        const prefix = /r2\.dev|cloudflarestorage/i.test(href)
          ? "R2 Cloud"
          : /pixeldrain/i.test(href)
            ? "PixelDrain"
            : "Workers";
        const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/);
        const cleanLink = pm ? `https://pixeldrain.dev/api/file/${pm[1]}` : href;
        pushStream(prefix, cleanLink);
      } else if (/instant\s*dl|cloud\s*download/i.test(txt) && /^https?:\/\//i.test(href)) {
        pushStream("Cloud Direct", href);
      }
    });

    // Fetch /zfile and /wfile in parallel for extra fast Cloudflare Workers direct links
    const extraPages = [zfileUrl, wfileUrl].filter(Boolean);
    if (extraPages.length > 0) {
      const extraRes = await Promise.allSettled(
        extraPages.map((u) =>
          axios.get<string>(u, {
            headers: { "User-Agent": ua, Referer: curUrl },
            timeout: 10000,
            signal,
          }),
        ),
      );
      for (const er of extraRes) {
        if (er.status !== "fulfilled") continue;
        const $e = cheerio.load(String(er.value.data || ""));
        $e("a[href]").each((_, el) => {
          const href = ($e(el).attr("href") || "").trim();
          const txt = $e(el).text().replace(/\s+/g, " ").trim();
          if (
            /^https?:\/\//i.test(href) &&
            /workers\.dev|r2\.dev|cloudflarestorage\.com|pixeldrain\.|googleusercontent\.com/i.test(href) &&
            !/\.zip(?:$|\?)|\.rar(?:$|\?)/i.test(`${href} ${txt}`)
          ) {
            const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/);
            const cleanLink = pm ? `https://pixeldrain.dev/api/file/${pm[1]}` : href;
            const prefix = pm ? "PixelDrain" : /r2\./i.test(href) ? "R2 Cloud" : "Workers Direct";
            pushStream(prefix, cleanLink);
          }
        });
      }
    }

    return out;
  } catch {
    return [];
  }
}

async function resolveQualityItem(
  qa: ModQualityArchive,
  isSeriesEp: boolean,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  const candidateUrls: string[] = [];

  if (isSeriesEp && qa.epUrl) {
    candidateUrls.push(qa.epUrl);
  } else {
    try {
      const archRes = await axios.get<string>(qa.archiveUrl, {
        headers: { "User-Agent": ua, Referer: "https://moviesmod.ceo/" },
        timeout: 14000,
        signal,
      });
      const $a = cheerio.load(String(archRes.data || ""));
      $a("a[href]").each((_, el) => {
        const href = ($a(el).attr("href") || "").trim();
        const txt = $a(el).text().replace(/\s+/g, " ").trim();
        if (!href || /comment section|batch|zip/i.test(txt)) return;
        if (/thenaukriadda\.|driveseed\.|hubcloud\.|gdflix\./i.test(href)) {
          candidateUrls.push(href);
        }
      });
    } catch {
      return [];
    }
  }

  if (candidateUrls.length === 0) return [];

  // Resolve primary mirror first to avoid hammering thenaukriadda.in; fall back to mirror #2 only if needed
  const streams: Stream[] = [];
  const seen = new Set<string>();
  const resolveSingle = async (target: string): Promise<Stream[]> => {
    let hostUrl = target;
    if (/thenaukriadda\./i.test(target)) {
      hostUrl = await resolveThenaukriadda(target, providerContext, signal);
      if (!hostUrl) return [];
    }

    if (/driveseed\./i.test(hostUrl)) {
      return resolveDriveSeedUrl(hostUrl, qa, providerContext, signal, isDownload);
    }

    if (/\.mkv(?:$|\?)|\.mp4(?:$|\?)/i.test(hostUrl)) {
      return [
        {
          server: makeServerName("Direct", qa.audioHint || "", qa.qualityLabel, qa.size, isDownload),
          link: hostUrl,
          type: /\.mp4/i.test(hostUrl) ? "mp4" : "mkv",
          quality: qa.quality,
          tag: qa.size || undefined,
        },
      ];
    }

    try {
      const res = await axios.get<string>(hostUrl, {
        headers: { "User-Agent": ua, Referer: target },
        timeout: 12000,
        signal,
      });
      let html = String(res.data || "");
      const dblM = html.match(/atob\(\s*atob\(\s*['"]([^'"]+)['"]\s*\)\s*\)/);
      if (dblM) {
        const next = decodeBase64(decodeBase64(dblM[1]));
        if (/^https?:\/\//i.test(next)) {
          const rNext = await axios.get<string>(next, {
            headers: { "User-Agent": ua, Referer: hostUrl },
            timeout: 12000,
            signal,
          });
          html = String(rNext.data || "");
        }
      }
      const out: Stream[] = [];
      const $h = cheerio.load(html);
      $h("a[href]").each((_, el) => {
        const h = ($h(el).attr("href") || "").trim();
        if (
          /^https?:\/\//i.test(h) &&
          /r2\.dev|r2\.cloudflarestorage\.com|workers\.dev|pixeldrain\.|googleusercontent\.com/i.test(h) &&
          !/\.zip/i.test(h)
        ) {
          const bytesM = html.match(/(\d+(?:\.\d+)?\s*(?:MB|GB))/i);
          const sz = qa.size || bytesM?.[1] || formatBytes(0);
          out.push({
            server: makeServerName("Cloud", qa.audioHint || "", qa.qualityLabel, sz, isDownload),
            link: h,
            type: /\.mp4/i.test(h) ? "mp4" : "mkv",
            quality: qa.quality,
            tag: sz || undefined,
          });
        }
      });
      return out;
    } catch {
      return [];
    }
  };

  for (const target of candidateUrls.slice(0, 2)) {
    const list = await resolveSingle(target);
    for (const s of list) {
      if (!seen.has(s.link)) {
        seen.add(s.link);
        streams.push(s);
      }
    }
    if (streams.length > 0) break;
  }
  return streams;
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
  signal: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  const mvBundle = decodeBundle<ModQualityArchive[]>(link, "mm_mv");
  const epBundle = decodeBundle<ModQualityArchive[]>(link, "mm_ep");
  const isSeriesEp = Boolean(epBundle) || type === "series";
  const rawSources: ModQualityArchive[] =
    mvBundle || epBundle || [{ quality: "1080", qualityLabel: "1080p", size: "", archiveUrl: link }];

  const [preferredQuality, allowedResolutions, preferredHost] = await Promise.all([
    getSetting<string>(providerContext, "preferredQuality", "auto"),
    getSetting<string[]>(providerContext, "allowedResolutions", DEFAULT_ALLOWED_RESOLUTIONS),
    getSetting<string>(providerContext, "preferredHost", "auto"),
  ]);

  const allowedSet = new Set(allowedResolutions);
  let filtered = rawSources.filter((s) => allowedSet.has(s.quality));
  if (filtered.length === 0) filtered = rawSources;

  filtered.sort((a, b) => {
    if (preferredQuality !== "auto") {
      if (a.quality === preferredQuality && b.quality !== preferredQuality) return -1;
      if (b.quality === preferredQuality && a.quality !== preferredQuality) return 1;
    }
    return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
  });

  const imdbId = filtered.find((f) => f.imdbId)?.imdbId;
  const mediaType: "movie" | "tv" = type === "series" || isSeriesEp ? "tv" : "movie";

  const dedupedQualities: ModQualityArchive[] = [];
  const seenArch = new Set<string>();
  for (const item of filtered) {
    const key = `${item.archiveUrl}|${item.epUrl || ""}`;
    if (!seenArch.has(key)) {
      seenArch.add(key);
      dedupedQualities.push(item);
    }
  }

  const resolvedGroups: PromiseSettledResult<Stream[]>[] = [];
  const skipPromise =
    !isDownload && imdbId
      ? fetchIntroDbSkipByImdb(imdbId, mediaType, providerContext, signal)
      : Promise.resolve([] as SkipInterval[]);

  // Process up to 2 qualities at a time to stay well within rate limits on thenaukriadda
  for (let i = 0; i < dedupedQualities.length; i += 2) {
    const batch = dedupedQualities.slice(i, i + 2);
    const batchRes = await Promise.allSettled(
      batch.map((qa) =>
        resolveQualityItem(qa, Boolean(epBundle), providerContext, signal, isDownload),
      ),
    );
    resolvedGroups.push(...batchRes);
  }
  const skipChapters = await skipPromise;

  const allStreams: Stream[] = [];
  const seen = new Set<string>();
  for (const res of resolvedGroups) {
    if (res.status !== "fulfilled") continue;
    for (const st of res.value) {
      if (!seen.has(st.link)) {
        seen.add(st.link);
        if (skipChapters.length > 0 && !isDownload) st.skip = skipChapters;
        allStreams.push(st);
      }
    }
  }

  const hostScore = (s: Stream): number => {
    const low = s.server.toLowerCase() + " " + s.link.toLowerCase();
    if (preferredHost === "r2" && /r2\.dev|cloudflarestorage/i.test(low)) return 100;
    if (preferredHost === "workers" && /workers\.dev/i.test(low)) return 100;
    if (preferredHost === "pixeldrain" && /pixeldrain/i.test(low)) return 100;
    if (/r2\.dev|cloudflarestorage/i.test(low)) return 50;
    if (/workers\.dev/i.test(low)) return 40;
    if (/pixeldrain/i.test(low)) return 30;
    return 10;
  };

  allStreams.sort((a, b) => {
    const qa = parseInt(String(a.quality || "0"), 10) || 0;
    const qb = parseInt(String(b.quality || "0"), 10) || 0;
    if (preferredQuality !== "auto") {
      if (a.quality === preferredQuality && b.quality !== preferredQuality) return -1;
      if (b.quality === preferredQuality && a.quality !== preferredQuality) return 1;
    }
    if (qb !== qa) return qb - qa;
    return hostScore(b) - hostScore(a);
  });

  return allStreams;
};
