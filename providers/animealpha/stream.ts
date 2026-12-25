import { ProviderContext, SkipInterval, Stream } from "../types";
import { aggregateSeasonQualities } from "./episodes";
import {
  AlphaQualityDl,
  AlphaStreamRef,
  alphaFetchHtml,
  alphaFetchToken,
  alphaPostDownloadLinks,
  cleanText,
  decodeRef,
  fetchAniSkipChapters,
  getSetting,
  lookupMalIdByTitle,
  normalizeUrl,
  qualityDisplay,
  resolveAlphaRedirect,
  shortQualityFromLabel,
  sortQualitiesByPref,
} from "./helpers";

export interface ParsedDownloadDetails {
  size: string;
  quality: string;
  codec: string;
  audioList: string[];
  streamRedirectPath: string;
  downloadRedirectPath: string;
  iframeRedirectPath: string;
}

export function parseDownloadDetailsHtml(
  detailsHtml: string,
  playerHtml: string,
  cheerio: ProviderContext["cheerio"],
): ParsedDownloadDetails {
  const $d = cheerio.load(detailsHtml || "");
  const $p = cheerio.load(playerHtml || "");

  const size = cleanText($d("#dl-stat-size").text());
  const quality = cleanText($d("#dl-stat-quality").text());
  const codec = cleanText($d("#dl-stat-codec").text());

  const audioList: string[] = [];
  $d("#dl-audio-list li").each((_, el) => {
    const t = cleanText($d(el).text());
    if (t && !audioList.includes(t)) audioList.push(t);
  });

  const streamRedirectPath =
    $d(".player-grid").attr("data-stream")?.trim() || "";
  const downloadRedirectPath =
    $d("#download-now-btn").attr("data-href")?.trim() || "";
  const iframeRedirectPath =
    $p("iframe#anime-video-player").attr("src")?.trim() || "";

  return {
    size,
    quality,
    codec,
    audioList,
    streamRedirectPath,
    downloadRedirectPath,
    iframeRedirectPath,
  };
}

function replaceTokenInPath(dlPath: string, token: string): string {
  if (!token) return dlPath;
  if (/([?&])token=[^&]*/i.test(dlPath)) {
    return dlPath.replace(/([?&])token=[^&]*/i, `$1token=${encodeURIComponent(token)}`);
  }
  const sep = dlPath.includes("?") ? "&" : "?";
  return `${dlPath}${sep}token=${encodeURIComponent(token)}`;
}

async function resolveOneQuality(
  item: AlphaQualityDl,
  freshToken: string,
  isDownload: boolean,
  skip: SkipInterval[],
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<Stream[]> {
  const { cheerio } = providerContext;
  const dlPathWithToken = replaceTokenInPath(item.dlPath, freshToken);

  let page = await alphaFetchHtml(dlPathWithToken, providerContext, signal, {
    allowWebView: true,
  });
  if (!page.html) return [];

  let $ = cheerio.load(page.html);
  let linksUrl = $("#main-content").attr("data-links-url")?.trim() || "";
  if (!linksUrl) {
    const retryToken = await alphaFetchToken(providerContext, signal);
    if (retryToken && retryToken !== freshToken) {
      page = await alphaFetchHtml(
        replaceTokenInPath(item.dlPath, retryToken),
        providerContext,
        signal,
        { allowWebView: false },
      );
      if (page.html) {
        $ = cheerio.load(page.html);
        linksUrl = $("#main-content").attr("data-links-url")?.trim() || "";
      }
    }
  }
  if (!linksUrl) {
    linksUrl = dlPathWithToken.replace(/^\/download\//, "/download-links/");
  }
  if (!linksUrl) return [];

  let postResp = await alphaPostDownloadLinks(
    linksUrl,
    page.url,
    providerContext,
    signal,
  );
  if (!postResp) return [];

  let parsed = parseDownloadDetailsHtml(
    postResp.details_html || "",
    postResp.player_html || "",
    cheerio,
  );

  const pickCandidates = (p: ParsedDownloadDetails) =>
    isDownload
      ? [p.downloadRedirectPath, p.streamRedirectPath, p.iframeRedirectPath]
      : [p.streamRedirectPath, p.downloadRedirectPath, p.iframeRedirectPath];

  let resolvedUrl = "";
  let resolvedUa = page.ua;
  let bouncedCookie = false;
  for (const cand of pickCandidates(parsed)) {
    if (!cand) continue;
    const redir = await resolveAlphaRedirect(
      cand,
      page.url,
      providerContext,
      signal,
    );
    if (redir.url) {
      resolvedUrl = redir.url;
      if (redir.ua) resolvedUa = redir.ua;
      break;
    }
    if (redir.bouncedWithNewCookie) bouncedCookie = true;
  }

  // If /r/ issued a fresh av1_client_id cookie, re-POST /download-links/ once with the bound session
  if (!resolvedUrl && bouncedCookie) {
    postResp = await alphaPostDownloadLinks(
      linksUrl,
      page.url,
      providerContext,
      signal,
    );
    if (postResp) {
      parsed = parseDownloadDetailsHtml(
        postResp.details_html || "",
        postResp.player_html || "",
        cheerio,
      );
      for (const cand of pickCandidates(parsed)) {
        if (!cand) continue;
        const redir = await resolveAlphaRedirect(
          cand,
          page.url,
          providerContext,
          signal,
        );
        if (redir.url) {
          resolvedUrl = redir.url;
          if (redir.ua) resolvedUa = redir.ua;
          break;
        }
      }
    }
  }

  if (!resolvedUrl) return [];

  const qShort = shortQualityFromLabel(parsed.quality || item.q);
  const qDisp = qualityDisplay(qShort);
  const codec = parsed.codec || "AV1";
  const audioTag =
    parsed.audioList.length > 1
      ? `Dual Audio (${parsed.audioList.map((a) => (a.startsWith("Japanese") ? "JP" : a.startsWith("English") ? "EN" : a)).join("+")})`
      : parsed.audioList[0]
        ? parsed.audioList[0]
        : "Sub";
  const sizeBadge = parsed.size ? ` [${parsed.size}]` : "";
  const modePrefix = isDownload ? "AnimeAlpha Download" : "AnimeAlpha Direct";

  const tags: string[] = [qDisp, `${codec} MKV`, audioTag, "Embedded ASS Subtitles"];
  if (parsed.size) tags.push(parsed.size);

  const headers: Record<string, string> = {
    Referer: `${page.baseUrl}/`,
    "User-Agent": resolvedUa || "Mozilla/5.0",
  };
  // Include cookie header on first-party /r/ URLs if unresolved, omit unnecessary cookie on CDN
  const normalizedCdn = normalizeUrl(resolvedUrl, page.baseUrl);

  return [
    {
      server: `${modePrefix} • ${audioTag} • ${qDisp} ${codec}${sizeBadge}`,
      link: normalizedCdn,
      type: "mkv",
      quality: qShort as "360" | "480" | "720" | "1080" | "2160",
      tag: parsed.size || undefined,
      tags,
      headers,
      skip: !isDownload && skip.length > 0 ? skip : undefined,
    },
  ];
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
  void type;
  const ref = decodeRef<AlphaStreamRef>("alpha_stream", link);

  let qualities: AlphaQualityDl[] = ref?.qualities ? [...ref.qualities] : [];
  const epNum = ref?.ep || 1;
  const title = ref?.title || "Anime";
  let malId = ref?.malId || 0;

  if (qualities.length === 0 && ref?.episodesFallback?.length) {
    const merged = await aggregateSeasonQualities(
      ref.episodesFallback,
      providerContext,
      signal,
    );
    const epItem = merged.get(epNum) || Array.from(merged.values())[0];
    if (epItem?.qualities.length) {
      qualities = epItem.qualities;
    }
  }

  if (qualities.length === 0 && /\/download\//i.test(link)) {
    const qM = link.match(/\/download\/[^/]+\/[^/]+\/([^/]+)/i);
    const qShort = shortQualityFromLabel(qM ? decodeURIComponent(qM[1]) : "1080");
    qualities = [{ q: qShort, label: qualityDisplay(qShort), dlPath: link }];
  }

  if (qualities.length === 0) return [];

  const [preferredQuality, enableAniSkip, freshToken] = await Promise.all([
    getSetting<string>(providerContext, "preferredQuality", "auto"),
    getSetting<boolean>(providerContext, "enableAniSkip", true),
    alphaFetchToken(providerContext, signal),
  ]);

  let skipChapters: SkipInterval[] = [];
  if (!isDownload && enableAniSkip && epNum > 0) {
    if (!malId && title) {
      malId = await lookupMalIdByTitle(title, providerContext, signal);
    }
    if (malId > 0) {
      skipChapters = await fetchAniSkipChapters(
        malId,
        epNum,
        providerContext,
        signal,
      );
    }
  }

  const ordered = sortQualitiesByPref(qualities, preferredQuality);
  const firstItem = ordered[0];
  const restItems = ordered.slice(1);

  // Resolve top quality first so any initial Anubis WebView prompt settles once before fanning out
  const out: Stream[] = [];
  const firstStreams = await resolveOneQuality(
    firstItem,
    freshToken,
    Boolean(isDownload),
    skipChapters,
    providerContext,
    signal,
  );
  out.push(...firstStreams);

  if (restItems.length > 0) {
    const settled = await Promise.allSettled(
      restItems.map((q) =>
        resolveOneQuality(
          q,
          freshToken,
          Boolean(isDownload),
          skipChapters,
          providerContext,
          signal,
        ),
      ),
    );
    for (const res of settled) {
      if (res.status === "fulfilled" && res.value.length > 0) {
        out.push(...res.value);
      }
    }
  }

  return out;
};
