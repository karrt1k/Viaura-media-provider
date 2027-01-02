import { ProviderContext, Stream } from "../types";
import {
  extractOrigin,
  FALLBACK_UA,
  fetchHtml,
  getBaseUrl,
  getSetting,
  normalizeUrl,
} from "./helpers";

function parseRavokMasterQualities(
  m3u8Text: string,
  masterUrl: string,
): { quality: string; url: string }[] {
  const lines = m3u8Text.split(/\r?\n/);
  const out: { quality: string; url: string }[] = [];
  const origin = extractOrigin(masterUrl);
  const baseDir = masterUrl.slice(0, masterUrl.lastIndexOf("/") + 1);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const resM = line.match(/RESOLUTION=\d+x(\d+)/i);
    const next = (lines[i + 1] || "").trim();
    if (!next || next.startsWith("#")) continue;
    const q = resM?.[1] || "auto";
    const resolved = /^https?:\/\//i.test(next)
      ? next
      : next.startsWith("/")
        ? `${origin}${next}`
        : `${baseDir}${next}`;
    out.push({ quality: q, url: resolved });
  }
  return out;
}

async function resolveRavokIframe(
  iframeUrl: string,
  pageUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Stream[]> {
  const { axios, commonHeaders } = providerContext;
  const ua = commonHeaders["User-Agent"] || FALLBACK_UA;
  const origin = extractOrigin(iframeUrl);
  const hashM = iframeUrl.match(/\/video\/([a-f0-9]+)/i);
  if (!origin || !hashM?.[1]) return [];
  const hash = hashM[1];
  const baseSiteOrigin = extractOrigin(pageUrl) || "https://animesalt.pw";

  try {
    const apiUrl = `${origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`;
    const body = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(`${baseSiteOrigin}/`)}`;
    const res = await axios.post<string | { hls?: boolean; videoSource?: string; securedLink?: string }>(
      apiUrl,
      body,
      {
        headers: {
          "User-Agent": ua,
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Requested-With": "XMLHttpRequest",
          Referer: iframeUrl,
          Origin: origin,
        },
        timeout: 15000,
        signal,
      },
    );
    const data =
      typeof res.data === "string"
        ? (JSON.parse(res.data) as { hls?: boolean; videoSource?: string; securedLink?: string })
        : res.data;
    const masterUrl = (data?.videoSource || data?.securedLink || "").trim();
    if (!masterUrl || !/^https?:\/\//i.test(masterUrl)) return [];

    const streamHeaders = {
      "User-Agent": ua,
      Referer: `${origin}/`,
      Origin: origin,
    };

    const streams: Stream[] = [
      {
        server: "AnimeSalt HLS (Multi-Audio)",
        link: masterUrl,
        type: data?.hls === false && /\.mp4/i.test(masterUrl) ? "mp4" : "m3u8",
        quality: "auto",
        headers: streamHeaders,
      },
    ];

    // Best-effort probe of master playlist to report detected languages
    try {
      const mRes = await axios.get<string>(masterUrl, {
        headers: streamHeaders,
        timeout: 10000,
        signal,
        responseType: "text",
      });
      const mText = String(mRes.data || "");
      const langs = Array.from(
        new Set(
          Array.from(mText.matchAll(/TYPE=AUDIO[^,\n]*.*?NAME="([^"]+)"/gi)).map(
            (m) => m[1],
          ),
        ),
      );
      if (langs.length > 0) {
        streams[0].server = `AnimeSalt HLS (${langs.slice(0, 4).join("/")})`;
        streams[0].tags = langs;
      }
      const variants = parseRavokMasterQualities(mText, masterUrl);
      if (variants.length > 0) {
        const bestQ = variants
          .map((v) => parseInt(v.quality, 10))
          .filter((n) => Number.isFinite(n))
          .sort((a, b) => b - a)[0];
        if (bestQ) streams[0].quality = String(bestQ);
      }
    } catch {
      // Master URL already valid even if probe skipped
    }

    return streams;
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
  const preferredQuality = await getSetting<string>(
    providerContext,
    "preferredQuality",
    "auto",
  );
  const html = await fetchHtml(pageUrl, providerContext, `${baseUrl}/`, false, signal);
  const { cheerio } = providerContext;
  const $ = cheerio.load(html);

  const iframes: string[] = [];
  const seen = new Set<string>();
  $("iframe").each((_, el) => {
    const src = normalizeUrl(
      $(el).attr("src") || $(el).attr("data-src") || "",
      baseUrl,
    );
    if (src && !seen.has(src)) {
      seen.add(src);
      iframes.push(src);
    }
  });

  // Also check raw HTML for ravok /video/ links
  const rawRavok = html.match(/https?:\/\/[a-z0-9.-]*ravok\.[a-z]+\/video\/[a-f0-9]+/gi) || [];
  for (const r of rawRavok) {
    if (!seen.has(r)) {
      seen.add(r);
      iframes.unshift(r);
    }
  }

  const tasks: Promise<Stream[]>[] = [];
  for (const src of iframes) {
    if (/\/video\/[a-f0-9]+/i.test(src) && !/megaplay|abyss|plyr/i.test(src)) {
      tasks.push(resolveRavokIframe(src, pageUrl, providerContext, signal));
    }
  }

  const settled = await Promise.allSettled(tasks);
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

  if (preferredQuality && preferredQuality !== "auto") {
    out.sort((a, b) => {
      const aMatch = a.quality === preferredQuality ? 0 : 1;
      const bMatch = b.quality === preferredQuality ? 0 : 1;
      return aMatch - bMatch;
    });
  }

  return out;
};
