import { ProviderContext, SkipInterval, Stream } from "../types";
import {
  decodeBase64,
  decodeBundle,
  DEFAULT_ALLOWED_RESOLUTIONS,
  fetchIntroDbSkipByImdb,
  formatBytes,
  getSetting,
  QualityArchiveLink,
} from "./helpers";

function makeServerName(
  serverPrefix: string,
  qualityLabel: string,
  size: string,
  isDownload?: boolean,
): string {
  const sizePart = size ? ` [${size}]` : "";
  const dlPart = isDownload ? " Download" : "";
  return `${serverPrefix}${dlPart} • ${qualityLabel}${sizePart}`;
}

async function extractGdFlixStreams(
  gdflixUrl: string,
  quality: string,
  qualityLabel: string,
  size: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const cleanUrl = gdflixUrl.replace(/([^:])\/\/+/g, "$1/");
  let html = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await axios.get<string>(cleanUrl, {
        headers: { ...commonHeaders, Referer: "https://bollydrive.bond/" },
        timeout: 8000,
        signal,
      });
      html = String(res.data || "");
      if (html) break;
    } catch {
      if (attempt === 1) return [];
    }
  }
  if (!html) return [];

  const $ = cheerio.load(html);
  const streams: Stream[] = [];
  const seen = new Set<string>();

  $("a[href]").each((_, el) => {
    const a = $(el);
    let href = (a.attr("href") || "").trim();
    const txt = a.text().replace(/\s+/g, " ").trim();
    if (!/^https?:\/\//i.test(href)) return;
    const isDirectMatch =
      /instadl|fastcdn|r2\.cloudflarestorage|workers\.dev|pixeldrain\.|zfile|\.(?:mkv|mp4)(?:\?|$)/i.test(
        href,
      ) ||
      /instant\s*dl|fast\s*cloud|cloud\s*download|direct\s*download|resumeble/i.test(
        txt,
      );
    if (!isDirectMatch) return;

    const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/);
    let prefix = "GDFlix";
    if (pm) {
      href = `https://pixeldrain.dev/api/file/${pm[1]}`;
      prefix = "PixelDrain";
    }
    if (seen.has(href)) return;
    seen.add(href);
    streams.push({
      server: makeServerName(prefix, qualityLabel, size, isDownload),
      link: href,
      type: href.includes(".mp4") ? "mp4" : "mkv",
      quality,
      tag: size || undefined,
      headers: pm ? undefined : { Referer: cleanUrl },
    });
  });

  return streams;
}

async function extractVCloudStreams(
  vcloudUrl: string,
  quality: string,
  qualityLabel: string,
  size: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const res = await axios.get<string>(vcloudUrl, {
    headers: { ...commonHeaders, Referer: "https://dd.bollydrive.bond/" },
    signal,
  });
  const html = String(res.data || "");

  let nextUrl = vcloudUrl;
  const dblMatch = html.match(/atob\(\s*atob\(\s*['"]([^'"]+)['"]\s*\)\s*\)/);
  if (dblMatch) {
    nextUrl = decodeBase64(decodeBase64(dblMatch[1]));
  } else {
    const varMatch = html.match(/var\s+url\s*=\s*['"]([^'"]+)['"]/);
    if (varMatch) nextUrl = varMatch[1];
  }

  let finalHtml = html;
  if (nextUrl && nextUrl !== vcloudUrl) {
    const nextRes = await axios.get<string>(nextUrl, {
      headers: { ...commonHeaders, Referer: vcloudUrl },
      signal,
    });
    finalHtml = String(nextRes.data || "");
  }

  const $ = cheerio.load(finalHtml);
  const streams: Stream[] = [];
  const seen = new Set<string>();

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (!/^https?:\/\//i.test(href)) return;

    let prefix = "";
    let resolved = href;
    if (/r2\.cloudflarestorage\.com/i.test(href)) {
      prefix = "VCloud R2";
    } else if (/workers\.dev/i.test(href)) {
      prefix = "VCloud CF";
    } else if (/pixeldrain\./i.test(href)) {
      prefix = "PixelDrain";
      const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/);
      if (pm) resolved = `https://pixeldrain.dev/api/file/${pm[1]}`;
    } else if (/\.(mp4|mkv)(\?|$)/i.test(href)) {
      prefix = "VCloud Direct";
    }

    if (!prefix || seen.has(resolved)) return;
    seen.add(resolved);
    streams.push({
      server: makeServerName(prefix, qualityLabel, size, isDownload),
      link: resolved,
      type: resolved.includes(".mp4") ? "mp4" : "mkv",
      quality,
      tag: size || undefined,
      headers: { Referer: nextUrl },
    });
  });

  return streams;
}

async function resolveDdBollyDrive(
  item: QualityArchiveLink,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const originMatch = item.archiveUrl.match(/^(https?:\/\/[^/]+)/i);
  const origin = originMatch?.[1] || "https://dd.bollydrive.bond";

  const res = await axios.get<string>(item.archiveUrl, {
    headers: { ...commonHeaders, Referer: "https://movienation.mom/" },
    signal,
  });
  const $ = cheerio.load(res.data);

  let size = item.size;
  const titleTxt = $("title").text();
  const titleSizeM = titleTxt.match(/\[(\d+(?:\.\d+)?\s*(?:MB|GB))\]/i);
  if (titleSizeM) size = titleSizeM[1];

  const streams: Stream[] = [];
  const tasks: Promise<void>[] = [];

  $('a[href*="__direct_download"]').each((_, el) => {
    const rawHref = $(el).attr("href") || "";
    const abs = rawHref.startsWith("http")
      ? rawHref
      : `${origin}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    tasks.push(
      (async () => {
        try {
          const dlRes = await axios.get<string>(abs, {
            headers: { ...commonHeaders, Referer: item.archiveUrl },
            maxRedirects: 0,
            validateStatus: (s: number) => s >= 200 && s < 400,
            signal,
          } as Parameters<typeof axios.get>[1]);
          const hdrs = (dlRes as { headers?: Record<string, string> })?.headers;
          const loc = hdrs?.location || hdrs?.Location;
          const respUrl =
            loc ||
            (dlRes as { request?: { res?: { responseUrl?: string } } })?.request
              ?.res?.responseUrl;
          if (respUrl && respUrl !== abs && /^https?:\/\//i.test(respUrl)) {
            streams.push({
              server: makeServerName("G-Direct", item.qualityLabel, size, isDownload),
              link: respUrl,
              type: "mkv",
              quality: item.quality,
              tag: size || undefined,
            });
          }
        } catch {
          // Fallback: extract encoded target ?u=...
          const uMatch = abs.match(/[?&]u=([^&]+)/);
          if (uMatch) {
            const decoded = decodeBase64(decodeURIComponent(uMatch[1]));
            if (/^https?:\/\//i.test(decoded)) {
              streams.push({
                server: makeServerName("G-Direct", item.qualityLabel, size, isDownload),
                link: decoded,
                type: "mkv",
                quality: item.quality,
                tag: size || undefined,
              });
            }
          }
        }
      })(),
    );
  });

  $('a[href*="vcloud."]').each((_, el) => {
    const href = $(el).attr("href") || "";
    tasks.push(
      extractVCloudStreams(
        href,
        item.quality,
        item.qualityLabel,
        size,
        providerContext,
        signal,
        isDownload,
      )
        .then((s) => {
          streams.push(...s);
        })
        .catch(() => {}),
    );
  });

  $('a[href*="gdflix."]').each((_, el) => {
    const href = $(el).attr("href") || "";
    tasks.push(
      extractGdFlixStreams(
        href,
        item.quality,
        item.qualityLabel,
        size,
        providerContext,
        signal,
        isDownload,
      )
        .then((s) => {
          streams.push(...s);
        })
        .catch(() => {}),
    );
  });

  await Promise.allSettled(tasks);
  return streams;
}

async function resolveBollyDriveFile(
  item: QualityArchiveLink,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const originMatch = item.archiveUrl.match(/^(https?:\/\/[^/]+)/i);
  const origin = originMatch?.[1] || "https://bollydrive.bond";

  const res = await axios.get<string>(item.archiveUrl, {
    headers: { ...commonHeaders, Referer: "https://movienation.mom/" },
    signal,
  });
  const html = String(res.data || "");
  const $ = cheerio.load(html);

  const shareIdMatch =
    item.archiveUrl.match(/\/file\/(\d+)/) ||
    html.match(/data-shareid=["'](\d+)["']/);
  const shareId = shareIdMatch?.[1] || "";

  let exactSize = item.size;
  const copyLinkTxt = $("p, .card-header, h5, h4")
    .filter((_, el) => /\.(mkv|mp4)\b/i.test($(el).text()))
    .first()
    .text();
  const pageSizeMatch = (copyLinkTxt || "").match(
    /-\s*(\d+(?:\.\d+)?\s*(?:MB|GB))\b/i,
  );
  if (pageSizeMatch) {
    exactSize = pageSizeMatch[1].replace(/\s+/g, " ").trim();
  }

  const streams: Stream[] = [];
  const tasks: Promise<void>[] = [];

  // 1. R2 Direct AJAX endpoint -> direct cloudflare R2 MP4 + exact byte size
  if (shareId) {
    tasks.push(
      (async () => {
        try {
          const r2Res = await axios.get<{
            status?: string;
            download_url?: string;
            job?: { bytes_total?: number };
          }>(
            `${origin}/ajax.php?ajax=r2_direct&op=status&id=${encodeURIComponent(shareId)}`,
            {
              headers: {
                ...commonHeaders,
                "X-Requested-With": "XMLHttpRequest",
                Accept: "application/json",
                Referer: item.archiveUrl,
              },
              signal,
            },
          );
          const d =
            typeof r2Res.data === "string"
              ? (JSON.parse(r2Res.data) as {
                  status?: string;
                  download_url?: string;
                  job?: { bytes_total?: number };
                })
              : r2Res.data;
          if (d?.status === "ready" && d.download_url) {
            const bytesSize = d.job?.bytes_total
              ? formatBytes(d.job.bytes_total)
              : exactSize;
            streams.push({
              server: makeServerName(
                "R2 Direct",
                item.qualityLabel,
                bytesSize || exactSize,
                isDownload,
              ),
              link: d.download_url,
              type: "mp4",
              quality: item.quality,
              tag: bytesSize || exactSize || undefined,
            });
          }
        } catch {
          // Ignore R2 lookup failure
        }
      })(),
    );

    // Check PixelDrain AJAX if ready button exists in page
    if (/pixeldrain_direct/i.test(html)) {
      tasks.push(
        (async () => {
          try {
            const pdRes = await axios.get<{
              status?: string;
              download_url?: string;
            }>(
              `${origin}/ajax.php?ajax=pixeldrain_direct&op=status&id=${encodeURIComponent(shareId)}`,
              {
                headers: {
                  ...commonHeaders,
                  "X-Requested-With": "XMLHttpRequest",
                  Accept: "application/json",
                  Referer: item.archiveUrl,
                },
                signal,
              },
            );
            const d =
              typeof pdRes.data === "string"
                ? (JSON.parse(pdRes.data) as {
                    status?: string;
                    download_url?: string;
                  })
                : pdRes.data;
            if (d?.status === "ready" && d.download_url) {
              streams.push({
                server: makeServerName(
                  "PixelDrain",
                  item.qualityLabel,
                  exactSize,
                  isDownload,
                ),
                link: d.download_url,
                type: "mkv",
                quality: item.quality,
                tag: exactSize || undefined,
              });
            }
          } catch {
            // Ignore PixelDrain failure
          }
        })(),
      );
    }
  }

  // 2. 10Gbps Direct Google Photos stream/download (data-dv)
  const tenGEl = $("button[data-dv], button[onclick*='handle10GbpsDownload']").first();
  if (tenGEl.length) {
    const dv = (tenGEl.attr("data-dv") || "").trim();
    const wk = (tenGEl.attr("data-wk") || "").trim();
    let tenGUrl = dv;
    if (!tenGUrl && wk) {
      const onclick = tenGEl.attr("onclick") || "";
      const b64M = onclick.match(/handle10GbpsDownload\([^,]+,\s*[^,]+,\s*['"]true['"],\s*['"]([^'"]+)['"]/);
      if (b64M) {
        const decoded = decodeBase64(b64M[1]);
        if (decoded) {
          tenGUrl = `${wk.replace(/\/+$/, "")}/?url=${encodeURIComponent(decoded)}`;
        }
      }
    }
    if (tenGUrl) {
      streams.push({
        server: makeServerName("10Gbps", item.qualityLabel, exactSize, isDownload),
        link: tenGUrl,
        type: "mkv",
        quality: item.quality,
        tag: exactSize || undefined,
      });
    }
  }

  // 3. GDFlix fallback mirror
  const gdHref = $('a[href*="gdflix."]').first().attr("href") || "";
  if (gdHref) {
    tasks.push(
      extractGdFlixStreams(
        gdHref,
        item.quality,
        item.qualityLabel,
        exactSize,
        providerContext,
        signal,
        isDownload,
      )
        .then((s) => {
          streams.push(...s);
        })
        .catch(() => {}),
    );
  }

  await Promise.allSettled(tasks);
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
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  void type;
  const preferredQuality = await getSetting<string>(
    providerContext,
    "preferredQuality",
    "auto",
  );
  const allowedResolutions = await getSetting<string[]>(
    providerContext,
    "allowedResolutions",
    DEFAULT_ALLOWED_RESOLUTIONS,
  );
  const preferredHost = await getSetting<string>(
    providerContext,
    "preferredHost",
    "auto",
  );

  let targets =
    decodeBundle<QualityArchiveLink[]>(link, "ep_bundle") ||
    decodeBundle<QualityArchiveLink[]>(link, "mv_bundle");

  if (!targets) {
    targets = [
      {
        quality: "1080",
        qualityLabel: "1080p",
        size: "",
        archiveUrl: link,
      },
    ];
  }

  const filtered = targets.filter(
    (t) =>
      allowedResolutions.length === 0 || allowedResolutions.includes(t.quality),
  );
  const activeTargets = filtered.length > 0 ? filtered : targets;

  const imdbId = targets.find((t) => t.imdbId)?.imdbId;
  const skipTask = fetchIntroDbSkipByImdb(
    imdbId,
    type === "series" ? "tv" : "movie",
    providerContext,
    signal,
  );

  const [perQuality, skips] = await Promise.all([
    Promise.allSettled(
    activeTargets.map(async (item) => {
      if (item.directUrl || item.vcloudUrl || item.gdflixUrl) {
        const directStreams: Stream[] = [];
        if (item.directUrl) {
          try {
            const dlRes = await providerContext.axios.get<string>(item.directUrl, {
              headers: {
                ...providerContext.commonHeaders,
                Referer: item.archiveUrl,
              },
              maxRedirects: 0,
              validateStatus: (s: number) => s >= 200 && s < 400,
              signal,
            } as Parameters<typeof providerContext.axios.get>[1]);
            const hdrs = (dlRes as { headers?: Record<string, string> })?.headers;
            const loc = hdrs?.location || hdrs?.Location;
            const respUrl =
              loc ||
              (dlRes as { request?: { res?: { responseUrl?: string } } })
                ?.request?.res?.responseUrl;
            if (respUrl && respUrl !== item.directUrl && /^https?:\/\//i.test(respUrl)) {
              directStreams.push({
                server: makeServerName("G-Direct", item.qualityLabel, item.size, isDownload),
                link: respUrl,
                type: "mkv",
                quality: item.quality,
                tag: item.size || undefined,
              });
            }
          } catch {
            const uMatch = item.directUrl.match(/[?&]u=([^&]+)/);
            if (uMatch) {
              const decoded = decodeBase64(decodeURIComponent(uMatch[1]));
              if (/^https?:\/\//i.test(decoded)) {
                directStreams.push({
                  server: makeServerName("G-Direct", item.qualityLabel, item.size, isDownload),
                  link: decoded,
                  type: "mkv",
                  quality: item.quality,
                  tag: item.size || undefined,
                });
              }
            }
          }
        }
        if (item.vcloudUrl) {
          try {
            directStreams.push(
              ...(await extractVCloudStreams(
                item.vcloudUrl,
                item.quality,
                item.qualityLabel,
                item.size,
                providerContext,
                signal,
                isDownload,
              )),
            );
          } catch {
            // Ignore single mirror failure
          }
        }
        if (item.gdflixUrl) {
          try {
            directStreams.push(
              ...(await extractGdFlixStreams(
                item.gdflixUrl,
                item.quality,
                item.qualityLabel,
                item.size,
                providerContext,
                signal,
                isDownload,
              )),
            );
          } catch {
            // Ignore single mirror failure
          }
        }
        return directStreams;
      }

      if (/\/\/dd\.bollydrive\./i.test(item.archiveUrl) || /\/genxfm/i.test(item.archiveUrl)) {
        return resolveDdBollyDrive(item, providerContext, signal, isDownload);
      }
      return resolveBollyDriveFile(item, providerContext, signal, isDownload);
    }),
    ),
    skipTask,
  ]);

  const allStreams: Stream[] = [];
  const seenStreamLinks = new Set<string>();
  for (const r of perQuality) {
    if (r.status === "fulfilled") {
      for (const s of r.value) {
        if (!s.link || seenStreamLinks.has(s.link)) continue;
        seenStreamLinks.add(s.link);
        allStreams.push(
          skips.length > 0 ? { ...s, skip: skips } : s,
        );
      }
    }
  }

  const hostScore = (server: string) => {
    if (preferredHost === "10gbps" && server.startsWith("10Gbps")) return 0;
    if (preferredHost === "gdflix" && server.startsWith("GDFlix")) return 0;
    if (server.startsWith("R2 Direct")) return 1;
    if (server.startsWith("10Gbps")) return 2;
    if (server.startsWith("G-Direct")) return 3;
    if (server.startsWith("PixelDrain")) return 4;
    if (server.startsWith("GDFlix")) return 5;
    return 6;
  };

  allStreams.sort((a, b) => {
    const qa = parseInt(a.quality || "0", 10) || 0;
    const qb = parseInt(b.quality || "0", 10) || 0;
    if (preferredQuality && preferredQuality !== "auto") {
      const pref = parseInt(preferredQuality, 10);
      if (qa === pref && qb !== pref) return -1;
      if (qb === pref && qa !== pref) return 1;
    }
    if (qb !== qa) return qb - qa;
    return hostScore(a.server) - hostScore(b.server);
  });

  return allStreams;
};
