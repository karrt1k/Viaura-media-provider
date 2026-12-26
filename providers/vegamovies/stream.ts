import { ProviderContext, SkipInterval, Stream } from "../types";
import {
  decodeBundle,
  DEFAULT_ALLOWED_RESOLUTIONS,
  extractAudioHint,
  extractOrigin,
  fetchIntroDbSkipByImdb,
  getSetting,
  isVegaWrapperHref,
  normalizeUrl,
  VegaHostLink,
  VegaQualityItem,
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

async function resolveGoFileUrl(
  gofileUrl: string,
  item: VegaQualityItem,
  sizeText: string,
  audioText: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  // Check built-in Viaura extractor first if injected
  try {
    const ext = (
      providerContext as unknown as {
        extractors?: {
          gofileExtractor?: (id: string) => Promise<{ link?: string; token?: string } | null>;
        };
      }
    ).extractors?.gofileExtractor;
    const idM = gofileUrl.match(/gofile\.io\/d\/([a-zA-Z0-9]+)/i);
    if (!idM?.[1]) return [];
    const contentId = idM[1];

    if (typeof ext === "function") {
      const r = await ext(contentId);
      if (r?.link) {
        return [
          {
            server: makeServerName("GoFile", audioText, item.qualityLabel, sizeText, isDownload),
            link: r.link,
            type: /\.mp4/i.test(r.link) ? "mp4" : "mkv",
            quality: item.quality,
            tag: sizeText || undefined,
            headers: r.token
              ? { Referer: "https://gofile.io/", Cookie: `accountToken=${r.token}` }
              : undefined,
          },
        ];
      }
    }

    // Minimal public API fallback when extractors is absent (e.g., CLI test runner)
    const { axios } = providerContext;
    const accRes = await axios.post<{ status?: string; data?: { token?: string } }>(
      "https://api.gofile.io/accounts",
      {},
      { headers: { Origin: "https://gofile.io", Referer: "https://gofile.io/" }, timeout: 8000, signal },
    );
    const accData = typeof accRes.data === "string" ? JSON.parse(accRes.data) : accRes.data;
    const token = accData?.data?.token;
    if (!token) return [];
    const cRes = await axios.get<{
      data?: { children?: Record<string, { link?: string; name?: string; size?: number }> };
    }>(`https://api.gofile.io/contents/${contentId}?contentFilter=&page=1&pageSize=100`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "https://gofile.io",
        Referer: "https://gofile.io/",
      },
      timeout: 8000,
      signal,
    });
    const cData = typeof cRes.data === "string" ? JSON.parse(cRes.data) : cRes.data;
    const children = Object.values(
      (cData?.data?.children || {}) as Record<
        string,
        { link?: string; name?: string; size?: number }
      >,
    );
    const file = children.find((f) => Boolean(f?.link) && !/\.zip$/i.test(f.name || ""));
    if (!file?.link) return [];
    return [
      {
        server: makeServerName("GoFile", audioText, item.qualityLabel, sizeText, isDownload),
        link: file.link,
        type: /\.mp4/i.test(file.link) ? "mp4" : "mkv",
        quality: item.quality,
        tag: sizeText || undefined,
        headers: { Referer: "https://gofile.io/", Cookie: `accountToken=${token}` },
      },
    ];
  } catch {
    return [];
  }
}

async function resolveXCloud(
  xcloudUrl: string,
  item: VegaQualityItem,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  try {
    const r0 = await axios.get<string>(xcloudUrl, {
      headers: { "User-Agent": ua, Referer: "https://vegamoviesgoat.com/" },
      timeout: 14000,
      signal,
    });
    const resolvedPageUrl =
      (r0 as { request?: { responseURL?: string; res?: { responseUrl?: string } } })
        ?.request?.res?.responseUrl ||
      (r0 as { request?: { responseURL?: string } })?.request?.responseURL ||
      xcloudUrl;
    const html0 = String(r0.data || "");
    const $0 = cheerio.load(html0);
    const body0 = $0("body").text().replace(/\s+/g, " ").trim();

    const exactSize =
      body0.match(/File\s*Size\s+(\d+(?:\.\d+)?\s*(?:MB|GB))/i)?.[1] ||
      item.size ||
      "";
    const audioBlock =
      body0.match(/Audio\s*Tracks\s+([^S]{2,80}?)(?:\s+Subtitle|\s+Copy|$)/i)?.[1] || "";
    const audioText = extractAudioHint(audioBlock) || item.audioHint || "";

    const tokHref =
      $0("a[href*='token=']").first().attr("href") ||
      $0("a:contains('Generate Direct Download')").first().attr("href") ||
      "";
    if (!tokHref) return [];

    const tokUrl = normalizeUrl(tokHref, extractOrigin(resolvedPageUrl) || resolvedPageUrl);
    const r1 = await axios.get<string>(tokUrl, {
      headers: { "User-Agent": ua, Referer: resolvedPageUrl },
      timeout: 14000,
      signal,
    });
    const html1 = String(r1.data || "");
    const $1 = cheerio.load(html1);
    const tokOrigin = extractOrigin(tokUrl) || extractOrigin(resolvedPageUrl);

    const targets: { label: string; redirectUrl: string }[] = [];
    $1("a[href*='/redirect/']").each((_, el) => {
      const href = ($1(el).attr("href") || "").trim();
      const txt = $1(el).text().replace(/\s+/g, " ").trim();
      if (!href || /zip|telegram|valueformoney/i.test(`${txt} ${href}`)) return;
      if (/\/redirect\/cloud|\/redirect\/dl|gofile|20gbps|cloud|15gbps|odin/i.test(`${txt} ${href}`)) {
        targets.push({ label: txt, redirectUrl: normalizeUrl(href, tokOrigin) });
      }
    });

    const out: Stream[] = [];
    const seen = new Set<string>();

    const settled = await Promise.allSettled(
      targets.slice(0, 4).map(async (t) => {
        const rr = await axios.get<string>(t.redirectUrl, {
          headers: { "User-Agent": ua, Referer: tokUrl },
          maxRedirects: 0,
          validateStatus: (s: number) => s >= 200 && s < 400,
          timeout: 10000,
          signal,
        } as Parameters<typeof axios.get>[1]);
        const hdrs = (rr as { headers?: Record<string, string> })?.headers;
        const loc = hdrs?.location || hdrs?.Location || "";
        return { label: t.label, loc };
      }),
    );

    for (const s of settled) {
      if (s.status !== "fulfilled" || !s.value.loc) continue;
      const { label, loc } = s.value;
      if (!/^https?:\/\//i.test(loc) || /\.zip(?:$|\?)/i.test(loc)) continue;

      if (/gofile\.io\/d\//i.test(loc)) {
        const gfStreams = await resolveGoFileUrl(
          loc,
          item,
          exactSize,
          audioText,
          providerContext,
          signal,
          isDownload,
        );
        for (const gs of gfStreams) {
          if (!seen.has(gs.link)) {
            seen.add(gs.link);
            out.push(gs);
          }
        }
        continue;
      }

      if (seen.has(loc)) continue;
      seen.add(loc);
      const prefix = /20gbps|cloud2/i.test(label)
        ? "XCloud R2 20Gbps"
        : /r2\.cloudflarestorage/i.test(loc)
          ? "XCloud R2 Cloud"
          : /odin/i.test(label)
            ? "XCloud Odin"
            : "XCloud Direct";
      out.push({
        server: makeServerName(prefix, audioText, item.qualityLabel, exactSize, isDownload),
        link: loc,
        type: /\.mp4(?:$|\?)/i.test(loc) ? "mp4" : "mkv",
        quality: item.quality,
        tag: exactSize || undefined,
      });
    }

    return out;
  } catch {
    return [];
  }
}

async function resolveGdFlix(
  gdflixUrl: string,
  item: VegaQualityItem,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  try {
    const res = await axios.get<string>(gdflixUrl, {
      headers: { "User-Agent": ua, Referer: "https://vegamoviesgoat.com/" },
      timeout: 8000,
      signal,
    });
    const html = String(res.data || "");
    const $ = cheerio.load(html);
    const out: Stream[] = [];
    const seen = new Set<string>();
    const size = item.size || html.match(/(\d+(?:\.\d+)?\s*(?:MB|GB))/i)?.[1] || "";

    $("a[href]").each((_, el) => {
      const href = ($(el).attr("href") || "").trim();
      const txt = $(el).text().replace(/\s+/g, " ").trim();
      if (!/^https?:\/\//i.test(href) || /\.zip(?:$|\?)/i.test(`${href} ${txt}`)) return;
      const isDirect =
        /instadl|fastcdn|r2\.cloudflarestorage|workers\.dev|pixeldrain\.|\.(?:mkv|mp4)(?:\?|$)/i.test(
          href,
        ) || /instant\s*dl|fast\s*cloud|cloud\s*download/i.test(txt);
      if (!isDirect) return;

      const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/);
      const finalLink = pm ? `https://pixeldrain.dev/api/file/${pm[1]}` : href;
      const prefix = pm ? "PixelDrain" : "GDFlix";
      if (seen.has(finalLink)) return;
      seen.add(finalLink);
      out.push({
        server: makeServerName(prefix, item.audioHint || "", item.qualityLabel, size, isDownload),
        link: finalLink,
        type: /\.mp4/i.test(finalLink) ? "mp4" : "mkv",
        quality: item.quality,
        tag: size || undefined,
        headers: pm ? undefined : { Referer: gdflixUrl },
      });
    });

    return out;
  } catch {
    return [];
  }
}

async function resolveQualityItem(
  item: VegaQualityItem,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  let hosts: VegaHostLink[] = item.hosts ? [...item.hosts] : [];

  if (hosts.length === 0 && item.wrapperUrl) {
    if (/xcloud/i.test(item.wrapperUrl)) {
      hosts.push({ name: "XCloud", url: item.wrapperUrl });
    } else {
      try {
        const res = await axios.get<string>(item.wrapperUrl, {
          headers: { "User-Agent": ua, Referer: "https://new3.vegamovies9.sbs/" },
          timeout: 14000,
          signal,
        });
        const $ = cheerio.load(String(res.data || ""));
        $(".entry-content a[href], main a[href]").each((_, el) => {
          const href = ($(el).attr("href") || "").trim();
          const txt = $(el).text().replace(/\s+/g, " ").trim();
          if (
            href &&
            isVegaWrapperHref(href) &&
            !/vegamoviesgoat\.|zip|telegram/i.test(`${txt} ${href}`)
          ) {
            hosts.push({ name: txt, url: href });
          }
        });
      } catch {
        return [];
      }
    }
  }

  if (hosts.length === 0) return [];

  const tasks: Promise<Stream[]>[] = [];
  for (const h of hosts) {
    if (/xcloud/i.test(h.url)) {
      tasks.push(resolveXCloud(h.url, item, providerContext, signal, isDownload));
    } else if (/gdflix\./i.test(h.url)) {
      tasks.push(resolveGdFlix(h.url, item, providerContext, signal, isDownload));
    }
  }

  const settled = await Promise.allSettled(tasks);
  const out: Stream[] = [];
  const seen = new Set<string>();
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const st of s.value) {
      if (!seen.has(st.link)) {
        seen.add(st.link);
        out.push(st);
      }
    }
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
  signal: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  const mvBundle = decodeBundle<VegaQualityItem[]>(link, "vg_mv");
  const epBundle = decodeBundle<VegaQualityItem[]>(link, "vg_ep");
  const rawSources: VegaQualityItem[] =
    mvBundle || epBundle || [{ quality: "1080", qualityLabel: "1080p", size: "", wrapperUrl: link }];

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
  const mediaType: "movie" | "tv" = type === "series" || Boolean(epBundle) ? "tv" : "movie";

  const [resolvedGroups, skipChapters] = await Promise.all([
    Promise.allSettled(
      filtered.map((item) =>
        resolveQualityItem(item, providerContext, signal, isDownload),
      ),
    ),
    !isDownload && imdbId
      ? fetchIntroDbSkipByImdb(imdbId, mediaType, providerContext, signal)
      : Promise.resolve([] as SkipInterval[]),
  ]);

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
    if (preferredHost === "r2" && /r2\.cloudflarestorage|xcloud r2/i.test(low)) return 100;
    if (preferredHost === "gofile" && /gofile/i.test(low)) return 100;
    if (preferredHost === "gdflix" && /gdflix|pixeldrain/i.test(low)) return 100;
    if (/20gbps|r2\.cloudflarestorage/i.test(low)) return 60;
    if (/gofile/i.test(low)) return 40;
    if (/pixeldrain|gdflix/i.test(low)) return 30;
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
