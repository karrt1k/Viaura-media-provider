import { ProviderContext, SkipInterval } from "../types";

export const DEFAULT_BASE_URL = "https://moviesmod.ceo";
export const DEFAULT_ALLOWED_RESOLUTIONS = ["2160", "1080", "720", "480"];

const KV_CF_COOKIE = "mm_cf_cookie";
const KV_CF_UA = "mm_cf_ua";
const KV_WAF_LOCK = "mm_waf_lock_ts";
const KV_WAF_COOLDOWN = "mm_waf_cooldown_until";
const WAF_LOCK_TTL_MS = 25000;
const WAF_COOLDOWN_MS = 25000;

export interface ModQualityArchive {
  quality: string;
  qualityLabel: string;
  size: string;
  archiveUrl: string;
  epUrl?: string;
  imdbId?: string;
  audioHint?: string;
}

export async function getSetting<T>(
  providerContext: ProviderContext,
  key: string,
  fallback: T,
): Promise<T> {
  try {
    const val = await providerContext.kvStore?.get<T>(key);
    return val !== undefined && val !== null && val !== "" ? val : fallback;
  } catch {
    return fallback;
  }
}

export async function getBaseUrl(
  providerContext: ProviderContext,
): Promise<string> {
  const custom = await getSetting<string>(
    providerContext,
    "baseUrlOverride",
    "",
  );
  const cleaned = custom.trim().replace(/\/+$/, "");
  if (cleaned && /^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  return DEFAULT_BASE_URL;
}

export function extractOrigin(url: string): string {
  const m = url.match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

export function normalizeUrl(
  href: string | undefined | null,
  baseUrl: string,
): string {
  if (!href) return "";
  const t = href.trim();
  if (!t || t.startsWith("#") || t.startsWith("javascript:")) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("//")) return `https:${t}`;
  const origin = extractOrigin(baseUrl) || DEFAULT_BASE_URL;
  if (t.startsWith("/")) return `${origin}${t}`;
  return `${origin}/${t}`;
}

export function buildPaginatedUrl(
  baseUrl: string,
  filter: string,
  page: number,
): string {
  const p = Math.max(1, page || 1);
  if (!filter || filter === "/") {
    return p === 1 ? `${baseUrl}/` : `${baseUrl}/page/${p}/`;
  }
  const full = normalizeUrl(filter, baseUrl);
  if (p === 1) return full;

  const qIdx = full.indexOf("?");
  if (qIdx >= 0) {
    const pathPart = full.slice(0, qIdx).replace(/\/+$/, "");
    const queryPart = full.slice(qIdx);
    return `${pathPart}/page/${p}/${queryPart}`;
  }
  return `${full.replace(/\/+$/, "")}/page/${p}/`;
}

export function parseQualityAndSize(text: string): {
  quality: string;
  qualityLabel: string;
  size: string;
} {
  const clean = text.replace(/\s+/g, " ").trim();
  const resMatch = clean.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
  let quality = "1080";
  let qualityLabel = "1080p";
  if (resMatch) {
    const r = resMatch[1].toLowerCase();
    if (r === "4k" || r === "2160p") {
      quality = "2160";
      qualityLabel = /4k/i.test(clean) ? "2160p 4K" : "2160p";
    } else {
      quality = r.replace("p", "");
      qualityLabel = `${quality}p`;
    }
  }
  if (/10bit/i.test(clean)) {
    qualityLabel = `${qualityLabel} 10bit`;
  } else if (/hevc|x265/i.test(clean)) {
    qualityLabel = `${qualityLabel} HEVC`;
  }

  const sizeMatch = clean.match(
    /(?:\[|\b)(\d+(?:\.\d+)?\s*(?:MB|GB)(?:\s*\/\s*E)?)(?:\]|\b)/i,
  );
  const size = sizeMatch ? sizeMatch[1].replace(/\s+/g, "").replace(/\/E$/i, "/E") : "";
  return { quality, qualityLabel, size };
}

export function extractAudioHint(text: string): string {
  const langs: string[] = [];
  if (/\bhindi\b/i.test(text)) langs.push("Hindi");
  if (/\benglish\b|\beng\b/i.test(text)) langs.push("English");
  if (/\btamil\b|\btam\b/i.test(text)) langs.push("Tamil");
  if (/\btelugu\b|\bteleugu\b|\btel\b/i.test(text)) langs.push("Telugu");
  if (/\bkorean\b|\bkor\b/i.test(text)) langs.push("Korean");
  if (/\bjapanese\b|\bjap\b/i.test(text)) langs.push("Japanese");
  if (langs.length >= 3) return langs.slice(0, 3).join("+");
  if (langs.length === 2) return `${langs[0]}+${langs[1]}`;
  if (langs.length === 1) return langs[0];
  if (/multi\s*audio/i.test(text)) return "Multi Audio";
  if (/dual\s*audio/i.test(text)) return "Dual Audio";
  return "";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export function cleanPostTitle(raw: string): string {
  return raw
    .replace(/^Download\s+/i, "")
    .replace(/\s*[-–|]\s*MoviesMod.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractBaseSeriesTitle(rawTitle: string): string {
  let t = cleanPostTitle(rawTitle);
  t = t
    .replace(/\s*\(?\[?(?:19|20)\d{2}(?:[-–](?:19|20)\d{2})?\]?\)?.*$/i, "")
    .replace(/\s*[\(\[]?\b(?:Season|S)\s*0*\d+.*$/i, "")
    .replace(/\s*\|\s*.*$/, "")
    .trim();
  return t || cleanPostTitle(rawTitle);
}

export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function extractSeasonSortInfo(title: string): {
  seasonNum: number;
  partNum: number;
  label: string;
} {
  const sRange = title.match(/\bSeason\s*(\d+)\s*[-–&]\s*(\d+)\b/i);
  if (sRange) {
    return {
      seasonNum: parseInt(sRange[1], 10) || 1,
      partNum: 0,
      label: `Season ${sRange[1]} - ${sRange[2]}`,
    };
  }
  const sMatch =
    title.match(/\bSeason\s*(\d+)\b/i) ||
    title.match(/\bComplete\s+Season\s*(\d+)\b/i) ||
    title.match(/\bS(\d{1,2})(?:E\d+|\b)/i);
  const seasonNum = sMatch ? parseInt(sMatch[1], 10) || 1 : 1;

  const pMatch =
    title.match(/\b(?:Part|Vol\.?|Volume)\s*(\d+)\b/i) ||
    title.match(/\bP[- ]?(\d+)\b/i);
  const partNum = pMatch ? parseInt(pMatch[1], 10) || 0 : 0;
  const label =
    partNum > 0
      ? `Season ${seasonNum} (Part ${partNum})`
      : `Season ${seasonNum}`;
  return { seasonNum, partNum, label };
}

export function decodeBase64(input: string): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  const clean = input
    .replace(/[\r\n\s]/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = chars.indexOf(clean[i] || "=");
    const c2 = chars.indexOf(clean[i + 1] || "=");
    const c3 = chars.indexOf(clean[i + 2] || "=");
    const c4 = chars.indexOf(clean[i + 3] || "=");
    if (c1 < 0 || c2 < 0) break;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0 && c3 < 64) bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 >= 0 && c4 < 64) bytes.push(((c3 & 3) << 6) | c4);
  }
  try {
    let pct = "";
    for (const b of bytes) pct += `%${b.toString(16).padStart(2, "0")}`;
    return decodeURIComponent(pct);
  } catch {
    return bytes.map((b) => String.fromCharCode(b)).join("");
  }
}

export function isMoviesModArchiveHref(href: string): boolean {
  return (
    /(?:links|episodes)\.modpro\.blog\/archives\//i.test(href) ||
    /(?:driveseed|hubcloud|gdflix|thenaukriadda)\./i.test(href)
  );
}

export interface CollectedSourceLink {
  text: string;
  url: string;
  headingHint: string;
}

export function collectPageSourceLinks(
  cheerio: ProviderContext["cheerio"],
  html: string,
): CollectedSourceLink[] {
  const $ = cheerio.load(html);
  const results: CollectedSourceLink[] = [];
  const seen = new Set<string>();

  $(".entry-content a[href], .thecontent a[href], article a[href]").each((_, el) => {
    const a = $(el);
    const href = (a.attr("href") || "").trim();
    if (!isMoviesModArchiveHref(href) || seen.has(href)) return;
    seen.add(href);

    let txt = a.text().replace(/\s+/g, " ").trim();
    if (/batch|zip\s*file/i.test(txt)) return;

    let headingHint = "";
    let cursor = a;
    for (let depth = 0; depth < 4 && cursor.length; depth++) {
      let prev = cursor.prev();
      let hops = 0;
      while (prev.length && hops < 12) {
        const headingEl = prev.is("h2, h3, h4, h5")
          ? prev
          : prev.find("h2, h3, h4, h5").last();
        const pt = (headingEl.length ? headingEl.text() : "")
          .replace(/\s+/g, " ")
          .trim();
        if (pt && !/^(?:storyline|screenshots|movie info|series info)/i.test(pt)) {
          headingHint = pt;
          break;
        }
        prev = prev.prev();
        hops++;
      }
      if (headingHint) break;
      cursor = cursor.parent();
    }

    if (
      (/^(?:download|episode)\s*links?$/i.test(txt) ||
        !/(?:2160p|4k|1080p|720p|480p|360p)/i.test(txt)) &&
      headingHint
    ) {
      txt = /^(?:download|episode)\s*links?$/i.test(txt)
        ? headingHint
        : `${txt} • ${headingHint}`;
    }

    results.push({ text: txt, url: href, headingHint });
  });

  return results;
}

export function encodeBundle(
  prefix: "mm_mv" | "mm_ep" | "mm_season",
  data: unknown,
): string {
  return `https://moviesmod.ceo/?${prefix}=${encodeURIComponent(JSON.stringify(data))}`;
}

export function decodeBundle<T>(
  url: string,
  prefix: "mm_mv" | "mm_ep" | "mm_season",
): T | null {
  const marker = `${prefix}=`;
  const idx = url.indexOf(marker);
  if (idx < 0) return null;
  let raw = url.slice(idx + marker.length);
  const amp = raw.indexOf("&");
  if (amp >= 0) raw = raw.slice(0, amp);
  try {
    return JSON.parse(decodeURIComponent(raw)) as T;
  } catch {
    return null;
  }
}

function isCfChallenge(body: string, status: number): boolean {
  if ((status === 403 || status === 503 || status === 429) && /just a moment|cf-chl|challenge-platform|turnstile/i.test(body)) {
    return true;
  }
  return /<title>Just a moment\.\.\.<\/title>|_cf_chl_opt|cf-browser-verification/i.test(body);
}

let pendingCfPromise: Promise<{ cookies: string; userAgent: string; html: string; url: string } | null> | null = null;

export async function modFetchHtml(
  url: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  referer?: string,
): Promise<string> {
  const { axios, commonHeaders, kvStore, openWebView } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const [savedCookie, savedUa, cooldown] = await Promise.all([
    getSetting<string>(providerContext, KV_CF_COOKIE, ""),
    getSetting<string>(providerContext, KV_CF_UA, ""),
    getSetting<number>(providerContext, KV_WAF_COOLDOWN, 0),
  ]);

  const makeHeaders = (cookie?: string, ua?: string): Record<string, string> => {
    const h: Record<string, string> = {
      "User-Agent":
        ua ||
        commonHeaders["User-Agent"] ||
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: referer || `${baseUrl}/`,
    };
    if (cookie) h.Cookie = cookie;
    return h;
  };

  const tryGet = async (cookie?: string, ua?: string) => {
    try {
      const res = await axios.get<string>(url, {
        headers: makeHeaders(cookie, ua),
        timeout: 14000,
        signal,
      });
      return {
        html: typeof res.data === "string" ? res.data : String(res.data || ""),
        status: (res as { status?: number }).status ?? 200,
      };
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: string } })?.response;
      return {
        html: typeof resp?.data === "string" ? resp.data : "",
        status: resp?.status ?? 0,
      };
    }
  };

  let attempt = await tryGet(savedCookie, savedUa);
  if (attempt.html && !isCfChallenge(attempt.html, attempt.status)) {
    return attempt.html;
  }

  if (
    isCfChallenge(attempt.html, attempt.status) &&
    cooldown <= Date.now() &&
    typeof openWebView === "function"
  ) {
    if (kvStore) {
      const lockTs = await getSetting<number>(providerContext, KV_WAF_LOCK, 0);
      if (lockTs > 0 && Date.now() - lockTs < WAF_LOCK_TTL_MS) {
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 350));
          const active = await getSetting<number>(providerContext, KV_WAF_LOCK, 0);
          if (!active) break;
        }
        const c2 = await getSetting<string>(providerContext, KV_CF_COOKIE, "");
        const u2 = await getSetting<string>(providerContext, KV_CF_UA, "");
        attempt = await tryGet(c2, u2);
        if (attempt.html && !isCfChallenge(attempt.html, attempt.status)) return attempt.html;
      }
    }

    if (!pendingCfPromise) {
      pendingCfPromise = (async () => {
        if (kvStore) await kvStore.set(KV_WAF_LOCK, Date.now()).catch(() => {});
        try {
          const res = await openWebView(url, {
            title: "MoviesMod Verification",
            description: "Completing security check...",
            waitForCookie: "cf_clearance",
            timeoutMs: 45000,
          });
          const ck = res.cookies || "";
          const ua = (res.userAgent || "").trim();
          if (kvStore) {
            if (ck) await kvStore.set(KV_CF_COOKIE, ck);
            if (ua) await kvStore.set(KV_CF_UA, ua);
          }
          return { cookies: ck, userAgent: ua, html: String(res.data || ""), url: String(res.url || url) };
        } catch {
          if (kvStore) await kvStore.set(KV_WAF_COOLDOWN, Date.now() + WAF_COOLDOWN_MS).catch(() => {});
          return null;
        } finally {
          if (kvStore) await kvStore.set(KV_WAF_LOCK, 0).catch(() => {});
        }
      })().finally(() => {
        pendingCfPromise = null;
      });
    }

    const solved = await pendingCfPromise;
    if (solved) {
      if (solved.html && !isCfChallenge(solved.html, 200)) return solved.html;
      attempt = await tryGet(solved.cookies, solved.userAgent);
      if (attempt.html && !isCfChallenge(attempt.html, attempt.status)) return attempt.html;
    }
  }

  return "";
}

/**
 * Unwraps MoviesMod's `en.thenaukriadda.in/?sid=...` multi-POST redirector directly
 * without blocking on client-side countdown timers.
 */
export async function resolveThenaukriadda(
  sidUrl: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<string> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const ua =
    commonHeaders["User-Agent"] ||
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  try {
    const r0 = await axios.get<string>(sidUrl, {
      headers: { "User-Agent": ua, Referer: "https://links.modpro.blog/" },
      timeout: 14000,
      signal,
    });
    const $0 = cheerio.load(String(r0.data || ""));
    const f0 = $0("form#lp-land, form[method='POST']").first();
    const act0 = f0.attr("action");
    const lpHttp = $0("input[name='_lp_http']").attr("value");
    if (!act0 || !lpHttp) return "";

    const r1 = await axios.post<string>(
      act0,
      `_lp_http=${encodeURIComponent(lpHttp)}`,
      {
        headers: {
          "User-Agent": ua,
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: sidUrl,
        },
        timeout: 14000,
        signal,
      },
    );
    const $1 = cheerio.load(String(r1.data || ""));
    const f1 = $1("form#lp-s1-form, form[method='POST']").first();
    const act1 = f1.attr("action");
    if (!act1) return "";

    const params: string[] = [];
    f1.find("input[name]").each((_, inp) => {
      const n = $1(inp).attr("name") || "";
      const v = $1(inp).attr("value") || "";
      if (n) params.push(`${encodeURIComponent(n)}=${encodeURIComponent(v)}`);
    });

    const r2 = await axios.post<string>(act1, params.join("&"), {
      headers: {
        "User-Agent": ua,
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: act0,
      },
      timeout: 14000,
      signal,
    });
    const html2 = String(r2.data || "");

    const goM =
      html2.match(/href['"]\s*,\s*['"](https?:\\?\/\\?\/[^'"]+\?lp_go=[^'"]+)['"]/i) ||
      html2.match(/(https?:\\?\/\\?\/[^'"\\\s]+\?lp_go=[^'"\\\s]+)/i);
    if (!goM?.[1]) return "";
    const goUrl = goM[1].replace(/\\\//g, "/");

    const scM = html2.match(
      /sc\(\s*['"]([^'"]+)['"]\s*,\s*encodeURIComponent\(\s*['"]([^'"]+)['"]\s*\)/i,
    );
    const cookieHeader = scM ? `${scM[1]}=${encodeURIComponent(scM[2])}` : "";

    const r3 = await axios.get<string>(goUrl, {
      headers: {
        "User-Agent": ua,
        Referer: act1,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      maxRedirects: 0,
      validateStatus: (s: number) => s >= 200 && s < 400,
      timeout: 14000,
      signal,
    } as Parameters<typeof axios.get>[1]);

    const hdrs = (r3 as { headers?: Record<string, string> })?.headers;
    if (hdrs?.location && /^https?:\/\//i.test(hdrs.location)) {
      return hdrs.location;
    }
    const body3 = String(r3.data || "");
    const repM =
      body3.match(/window\.location\.replace\s*\(\s*['"](https?:\\?\/\\?\/[^'"]+)['"]\s*\)/i) ||
      body3.match(/window\.location\.href\s*=\s*['"](https?:\\?\/\\?\/[^'"]+)['"]/i);
    if (repM?.[1]) {
      return repM[1].replace(/\\\//g, "/");
    }
    return "";
  } catch {
    return "";
  }
}

export async function fetchIntroDbSkipByImdb(
  imdbId: string | undefined,
  mediaType: "movie" | "tv",
  providerContext: ProviderContext,
  signal?: AbortSignal,
): Promise<SkipInterval[]> {
  if (!imdbId || !/^tt\d+/i.test(imdbId)) return [];
  try {
    void mediaType;
    const url = `https://api.theintrodb.org/v3/media?imdb_id=${encodeURIComponent(imdbId)}`;
    const res = await providerContext.axios.get<{
      intro?: { start_ms?: number; end_ms?: number | null }[];
      recap?: { start_ms?: number; end_ms?: number | null }[];
      credits?: { start_ms?: number; end_ms?: number | null }[];
    }>(url, { timeout: 3500, signal });
    const data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    const skips: SkipInterval[] = [];
    const pushAll = (
      items: { start_ms?: number; end_ms?: number | null }[] | undefined,
      title: string,
    ) => {
      if (!Array.isArray(items)) return;
      for (const it of items) {
        const from = Math.round((it.start_ms || 0) / 1000);
        const to = it.end_ms ? Math.round(it.end_ms / 1000) : 0;
        if (to > from && to - from >= 5) skips.push({ title, from, to });
      }
    };
    pushAll(data?.recap, "Recap");
    pushAll(data?.intro, "Intro");
    pushAll(data?.credits, "Credits");
    return skips;
  } catch {
    return [];
  }
}
