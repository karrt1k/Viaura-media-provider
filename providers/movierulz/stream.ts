import { ProviderContext, Stream } from "../types";
import {
  cleanHref,
  extractOrigin,
  FALLBACK_UA,
  fetchHtml,
  getBaseUrl,
  normalizeUrl,
} from "./helpers";

async function resolveVcdnlare(
  url: string,
  pageUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Stream[]> {
  const { axios, commonHeaders } = providerContext;
  const ua = commonHeaders["User-Agent"] || FALLBACK_UA;
  const origin = extractOrigin(url);
  try {
    const res = await axios.get<string>(url, {
      headers: {
        "User-Agent": ua,
        Referer: pageUrl,
        Accept: "text/html,*/*",
      },
      timeout: 15000,
      signal,
      responseType: "text",
    });
    const html = String(res.data || "");
    const m3u8Matches = html.match(
      /https?:\/\/[a-z0-9.-]*vcdnx\.[a-z]+\/hls\/[^\s"'<>\\]+/gi,
    );
    const genericM3u8 = html.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi);
    const hits = Array.from(
      new Set([...(m3u8Matches || []), ...(genericM3u8 || [])]),
    );
    return hits.map((h, idx) => ({
      server: hits.length > 1 ? `MovieRulz HLS ${idx + 1}` : "MovieRulz HLS",
      link: h.replace(/\\u002F/gi, "/").replace(/\\\//g, "/"),
      type: "m3u8",
      quality: "auto",
      headers: {
        "User-Agent": ua,
        Referer: `${origin}/`,
        Origin: origin,
      },
    }));
  } catch {
    return [];
  }
}

export const getStream = async function ({
  link,
  signal,
  providerContext,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  const baseUrl = await getBaseUrl(providerContext);
  const pageUrl = normalizeUrl(link, baseUrl);
  const html = await fetchHtml(pageUrl, providerContext, `${baseUrl}/`, signal);
  const { cheerio } = providerContext;
  const $ = cheerio.load(html);

  const vcdnUrls: string[] = [];
  const seen = new Set<string>();
  $("a[href], iframe[src]").each((_, el) => {
    const raw = $(el).attr("href") || $(el).attr("src") || "";
    const href = cleanHref(raw);
    if (!href || seen.has(href)) return;
    if (/vcdnlare\./i.test(href)) {
      seen.add(href);
      vcdnUrls.push(href);
    }
  });

  // Fallback raw HTML scan (handles broken whitespace in attributes)
  const rawMatches = html.match(/https?:\/\/[a-z0-9.-]*vcdnlare\.[a-z]+\/v\/[\s\r\n]*[a-zA-Z0-9_-]+(?:\?[^"'<>\s]*)?/gi) || [];
  for (const r of rawMatches) {
    const c = cleanHref(r).replace(/&amp;/g, "&");
    if (c && !seen.has(c)) {
      seen.add(c);
      vcdnUrls.push(c);
    }
  }

  const settled = await Promise.allSettled(
    vcdnUrls.map((u) => resolveVcdnlare(u, pageUrl, providerContext, signal)),
  );
  const out: Stream[] = [];
  const seenStream = new Set<string>();
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const s of r.value) {
      if (!seenStream.has(s.link)) {
        seenStream.add(s.link);
        out.push(s);
      }
    }
  }
  return out;
};
