import { Info, Link, Post, ProviderContext } from "../types";
import {
  buildQuery,
  decodeRef,
  detectRawEdition,
  encodeRef,
  extractBaseRawTitle,
  extractSlugFromUrl,
  formatRawStatus,
  getBaseUrl,
  getSetting,
  mr4uGetHtml,
  mr4uGetJson,
  normalizeTitleKey,
  normalizeUrl,
  pickImageUrl,
} from "./helpers";

const CHUNK_SIZE = 500;

interface Mr4uSearchResponse {
  results?: Array<{ name?: string; slug?: string }>;
}

function buildLinksForSlug(
  slug: string,
  edition: string,
  chapterCount: number,
  sortOrder: "asc" | "desc",
  title: string,
): Link[] {
  const total = Math.max(0, chapterCount);
  if (total === 0) return [];
  const batches = Math.ceil(total / CHUNK_SIZE);
  const out: Link[] = [];
  for (let i = 0; i < batches; i++) {
    const offset = i * CHUNK_SIZE;
    const start = offset + 1;
    const end = Math.min(total, offset + CHUNK_SIZE);
    const quality =
      batches === 1
        ? `Japanese RAW (${total} ch)`
        : `Japanese RAW (Ch ${start}–${end})`;
    out.push({
      title: edition,
      quality,
      episodesLink: encodeRef({
        k: "l",
        slug,
        offset,
        limit: CHUNK_SIZE,
        order: sortOrder,
        t: title,
      }),
    });
  }
  return out;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const ref = decodeRef(link);
  if (!ref || !ref.slug) {
    throw new Error("Invalid MangaRaw4u link reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
  const slug = ref.slug;
  const pageUrl = `${baseUrl}/manga/${slug}`;
  const sortOrder =
    (await getSetting<string>(providerContext, "chapterSort", "desc")) === "asc"
      ? "asc"
      : "desc";
  const mergeEditions = await getSetting<boolean>(
    providerContext,
    "mergeEditions",
    true,
  );

  const html = await mr4uGetHtml(pageUrl, providerContext);
  const $ = providerContext.cheerio.load(html);

  const rawTitle = (
    $("h1.detail-title").first().text() ||
    $("h1").first().text() ||
    ref.t ||
    slug
  )
    .replace(/\s+/g, " ")
    .trim();
  const baseTitle = extractBaseRawTitle(rawTitle) || rawTitle;

  const altTitles = $(".detail-alt-titles").first().text().replace(/\s+/g, " ").trim();
  const coverEl = $(".detail-poster img, .detail-cover img, img[src*='/cover/']").first();
  const coverThumb = pickImageUrl(
    (coverEl.attr() || {}) as Record<string, string | undefined>,
    baseUrl,
  );
  const fullCover = coverThumb.replace(/-thumb(\.[a-z]+)$/i, "$1");
  const poster = fullCover || coverThumb;

  const statusText = $(".detail-tag-year, .detail-status").text();
  const status = formatRawStatus(statusText);

  const scoreText = $(".detailScore").first().text().trim();
  const scoreMatch = scoreText.match(/\d+(?:\.\d+)?/);
  const rating = scoreMatch && Number(scoreMatch[0]) > 0 ? scoreMatch[0] : undefined;

  const rawSyn = $("#synopsisBox p")
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .join("\n\n");
  const synopsisParts: string[] = [];
  if (altTitles && altTitles !== rawTitle) {
    synopsisParts.push(`Alt Titles: ${altTitles}`);
  }
  if (rawSyn) {
    synopsisParts.push(rawSyn);
  }
  const synopsis =
    synopsisParts.join("\n\n").trim() || "Japanese raw manga from MangaRaw4u.";

  const tagSet = new Set<string>(["Manga", "RAW (Japanese)"]);
  $(".detail-genres a").each((_, el) => {
    const g = $(el).text().trim();
    if (g && tagSet.size < 12) tagSet.add(g);
  });

  const primaryEdition = detectRawEdition(rawTitle);
  const primaryChapterCount = $(".detail-chapter-row").length;

  const linkList: Link[] = buildLinksForSlug(
    slug,
    primaryEdition,
    primaryChapterCount,
    sortOrder,
    baseTitle,
  );

  // Check if a Colored / B&W edition of the exact same title exists on MangaRaw4u
  if (mergeEditions && baseTitle.length >= 2) {
    try {
      const sData = await mr4uGetJson<Mr4uSearchResponse>(
        `/api/search?${buildQuery([["q", baseTitle]])}`,
        providerContext,
      );
      const baseKey = normalizeTitleKey(baseTitle);
      for (const item of sData?.results || []) {
        const cSlug = (item?.slug || "").trim();
        const cName = (item?.name || "").trim();
        if (!cSlug || cSlug === slug) continue;
        const cKey = normalizeTitleKey(extractBaseRawTitle(cName));
        if (!cKey || cKey !== baseKey) continue;
        const cEdition = detectRawEdition(cName);
        if (cEdition === primaryEdition) continue;

        const cHtml = await mr4uGetHtml(`${baseUrl}/manga/${cSlug}`, providerContext);
        const $c = providerContext.cheerio.load(cHtml);
        const cCount = $c(".detail-chapter-row").length;
        if (cCount > 0) {
          linkList.push(
            ...buildLinksForSlug(cSlug, cEdition, cCount, sortOrder, baseTitle),
          );
          break;
        }
      }
    } catch {
      // Keep primary edition cleanly
    }
  }

  if (linkList.length === 0) {
    linkList.push({
      title: "No chapters available",
      directLinks: [],
    });
  }

  const recommendations: Post[] = [];
  $(".detail-recommendations a[href*='/manga/']").each((_, el) => {
    const a = $(el);
    const rSlug = extractSlugFromUrl(a.attr("href"));
    if (!rSlug || rSlug === slug) return;
    const imgEl = a.find("img").first();
    const rTitle = (
      a.find("h3, h4, .sidebar-title").first().text() ||
      imgEl.attr("alt") ||
      rSlug
    )
      .replace(/\s+/g, " ")
      .trim();
    const rImg = pickImageUrl(
      (imgEl.attr() || {}) as Record<string, string | undefined>,
      baseUrl,
    );
    if (!recommendations.some((x) => x.title === rTitle)) {
      recommendations.push({
        title: rTitle,
        link: encodeRef({ k: "m", slug: rSlug, t: rTitle }),
        image: rImg || normalizeUrl(imgEl.attr("src"), baseUrl),
        cornerTag: "RAW",
      });
    }
  });

  const info: Info & {
    status?: string;
    recommendations?: Post[];
  } = {
    title: rawTitle,
    synopsis,
    image: coverThumb || poster,
    poster,
    imdbId: "",
    type: "series",
    tags: Array.from(tagSet),
    status,
    rating,
    recommendations:
      recommendations.length > 0 ? recommendations.slice(0, 12) : undefined,
    webUrl: pageUrl,
    linkList,
  };

  return info;
};
