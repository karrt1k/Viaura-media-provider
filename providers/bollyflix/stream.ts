import { ProviderContext, Stream } from "../types";
import {
  BollyQualityRef,
  decodeBundle,
  extractOrigin,
  FALLBACK_UA,
  getSetting,
  normalizeUrl,
} from "./helpers";

function makeServerName(
  prefix: string,
  meta: BollyQualityRef,
  isDownload?: boolean,
): string {
  const audio = meta.audioHint ? ` • ${meta.audioHint}` : "";
  const size = meta.size ? ` [${meta.size}]` : "";
  const dl = isDownload ? " Download" : "";
  return `${prefix}${dl}${audio} • ${meta.qualityLabel}${size}`;
}

async function resolveGoFile(
  gofileUrl: string,
  meta: BollyQualityRef,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const idM = gofileUrl.match(/gofile\.io\/d\/([a-zA-Z0-9]+)/i);
  if (!idM?.[1]) return [];
  const contentId = idM[1];
  try {
    const ext = (
      providerContext as unknown as {
        extractors?: {
          gofileExtractor?: (
            id: string,
          ) => Promise<{ link?: string; token?: string } | null>;
        };
      }
    ).extractors?.gofileExtractor;
    if (typeof ext === "function") {
      const r = await ext(contentId);
      if (r?.link) {
        return [
          {
            server: makeServerName("GoFile", meta, isDownload),
            link: r.link,
            type: /\.mp4/i.test(r.link) ? "mp4" : "mkv",
            quality: meta.quality,
            tag: meta.size || undefined,
            headers: r.token
              ? { Referer: "https://gofile.io/", Cookie: `accountToken=${r.token}` }
              : undefined,
          },
        ];
      }
    }

    const { axios } = providerContext;
    const accRes = await axios.post<{ data?: { token?: string } }>(
      "https://api.gofile.io/accounts",
      {},
      {
        headers: { Origin: "https://gofile.io", Referer: "https://gofile.io/" },
        timeout: 10000,
        signal,
      },
    );
    const accData =
      typeof accRes.data === "string" ? JSON.parse(accRes.data) : accRes.data;
    const token = accData?.data?.token;
    if (!token) return [];

    const cRes = await axios.get<{
      data?: {
        children?: Record<string, { link?: string; name?: string; size?: number }>;
      };
    }>(
      `https://api.gofile.io/contents/${contentId}?contentFilter=&page=1&pageSize=100`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: "https://gofile.io",
          Referer: "https://gofile.io/",
        },
        timeout: 10000,
        signal,
      },
    );
    const cData =
      typeof cRes.data === "string" ? JSON.parse(cRes.data) : cRes.data;
    const children = Object.values(
      (cData?.data?.children || {}) as Record<
        string,
        { link?: string; name?: string; size?: number }
      >,
    );
    const file = children.find(
      (f) => Boolean(f?.link) && !/\.zip(?:$|\?)|\.rar(?:$|\?)/i.test(f.name || ""),
    );
    if (!file?.link) return [];

    return [
      {
        server: makeServerName("GoFile", meta, isDownload),
        link: file.link,
        type: /\.mp4/i.test(file.link) ? "mp4" : "mkv",
        quality: meta.quality,
        tag: meta.size || undefined,
        headers: {
          Referer: "https://gofile.io/",
          Cookie: `accountToken=${token}`,
        },
      },
    ];
  } catch {
    return [];
  }
}

async function resolveGdFlix(
  url: string,
  meta: BollyQualityRef,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua = commonHeaders["User-Agent"] || FALLBACK_UA;
  const out: Stream[] = [];
  const seen = new Set<string>();

  try {
    const r1 = await axios.get<string>(url, {
      headers: { "User-Agent": ua },
      timeout: 15000,
      signal,
      responseType: "text",
    });
    const h1 = String(r1.data || "");
    const finalUrl =
      (r1.request as { res?: { responseUrl?: string } } | undefined)?.res
        ?.responseUrl || url;
    const origin = extractOrigin(finalUrl) || extractOrigin(url);
    const $1 = cheerio.load(h1);

    let cflareUrl = "";
    const extraPages: string[] = [];
    $1("a[href]").each((_, el) => {
      const href = ($1(el).attr("href") || "").trim();
      if (/\/cflare\//i.test(href) && !cflareUrl) {
        cflareUrl = normalizeUrl(href, origin);
      } else if (/\/cloud\//i.test(href)) {
        const u = normalizeUrl(href, origin);
        if (u && !extraPages.includes(u)) extraPages.push(u);
      } else if (/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/i.test(href)) {
        const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/i);
        const clean = pm ? `https://pixeldrain.dev/api/file/${pm[1]}` : href;
        if (!seen.has(clean)) {
          seen.add(clean);
          out.push({
            server: makeServerName("PixelDrain", meta, isDownload),
            link: clean,
            type: /\.mp4/i.test(href) ? "mp4" : "mkv",
            quality: meta.quality,
            tag: meta.size || undefined,
          });
        }
      } else if (/r2\.dev|cloudflarestorage\.com|workers\.dev/i.test(href)) {
        if (!seen.has(href) && (isDownload || !/\.zip(?:$|\?)/i.test(href))) {
          seen.add(href);
          out.push({
            server: makeServerName("GDFlix Cloud", meta, isDownload),
            link: href,
            type: /\.mp4/i.test(href) ? "mp4" : "mkv",
            quality: meta.quality,
            tag: meta.size || undefined,
          });
        }
      }
    });

    if (cflareUrl) extraPages.unshift(cflareUrl);
    if (extraPages.length > 0) {
      const settled = await Promise.allSettled(
        extraPages.map((ep) =>
          axios.get<string>(ep, {
            headers: { "User-Agent": ua, Referer: finalUrl },
            timeout: 15000,
            signal,
            responseType: "text",
          }),
        ),
      );
      for (const r2 of settled) {
        if (r2.status !== "fulfilled") continue;
        const $2 = cheerio.load(String(r2.value.data || ""));
        $2("a[href]").each((_, el) => {
          const href = ($2(el).attr("href") || "").trim();
          if (!/^https?:\/\//i.test(href) || seen.has(href)) return;
          if (/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/i.test(href)) {
            const pm = href.match(/pixeldrain\.[^/]+\/(?:u|api\/file)\/([a-zA-Z0-9]+)/i);
            const clean = pm ? `https://pixeldrain.dev/api/file/${pm[1]}` : href;
            if (!seen.has(clean)) {
              seen.add(clean);
              out.push({
                server: makeServerName("PixelDrain", meta, isDownload),
                link: clean,
                type: "mkv",
                quality: meta.quality,
                tag: meta.size || undefined,
              });
            }
          } else if (/workers\.dev|r2\.dev|cloudpaglu|cloudflarestorage/i.test(href)) {
            if (!isDownload && /\.zip(?:$|\?)|\.rar(?:$|\?)/i.test(href)) return;
            seen.add(href);
            const prefix = /workers\.dev/i.test(href)
              ? "Workers Direct"
              : "GDFlix Fast";
            out.push({
              server: makeServerName(prefix, meta, isDownload),
              link: href,
              type: /\.zip(?:$|\?)/i.test(href)
                ? "zip"
                : /\.mp4/i.test(href)
                  ? "mp4"
                  : "mkv",
              quality: meta.quality,
              tag: meta.size || undefined,
            });
          }
        });
      }
    }
  } catch {
    // Skip failed GDFlix hop
  }

  return out;
}

async function resolveLinksMod(
  url: string,
  meta: BollyQualityRef,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  isDownload?: boolean,
): Promise<Stream[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua = commonHeaders["User-Agent"] || FALLBACK_UA;
  try {
    const res = await axios.get<string>(url, {
      headers: { "User-Agent": ua },
      timeout: 15000,
      signal,
      responseType: "text",
    });
    const $ = cheerio.load(String(res.data || ""));
    const tasks: Promise<Stream[]>[] = [];
    $("a[href]").each((_, el) => {
      const href = ($(el).attr("href") || "").trim();
      if (/gofile\.io\/d\//i.test(href)) {
        tasks.push(resolveGoFile(href, meta, providerContext, signal, isDownload));
      } else if (/gdflix\./i.test(href)) {
        tasks.push(resolveGdFlix(href, meta, providerContext, signal, isDownload));
      }
    });
    const settled = await Promise.allSettled(tasks);
    return settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  } catch {
    return [];
  }
}

export const getStream = async function ({
  link,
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
  const preferredHost = await getSetting<string>(
    providerContext,
    "preferredHost",
    "auto",
  );
  const bundle = decodeBundle(link);
  const meta: BollyQualityRef = bundle || {
    quality: "1080",
    qualityLabel: "1080p",
    size: "",
    links: [link],
  };

  const tasks: Promise<Stream[]>[] = [];
  for (const href of meta.links) {
    if (/gofile\.io\/d\//i.test(href)) {
      tasks.push(resolveGoFile(href, meta, providerContext, signal, isDownload));
    } else if (/linksmod\./i.test(href)) {
      tasks.push(resolveLinksMod(href, meta, providerContext, signal, isDownload));
    } else if (/fastdlserver\.|gdflix\./i.test(href)) {
      tasks.push(resolveGdFlix(href, meta, providerContext, signal, isDownload));
    }
  }

  const settled = await Promise.allSettled(tasks);
  const out: Stream[] = [];
  const seen = new Set<string>();
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const s of r.value) {
      if (!seen.has(s.link)) {
        seen.add(s.link);
        out.push(s);
      }
    }
  }

  if (preferredHost === "gdflix") {
    out.sort((a, b) => (a.server.includes("GoFile") ? 1 : -1) - (b.server.includes("GoFile") ? 1 : -1));
  } else if (preferredHost === "gofile") {
    out.sort((a, b) => (a.server.includes("GoFile") ? -1 : 1) - (b.server.includes("GoFile") ? -1 : 1));
  }

  return out;
};
