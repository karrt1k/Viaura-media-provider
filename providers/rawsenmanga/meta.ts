import { Info, Link, ProviderContext } from "../types";
import {
  SmSeriesItem,
  buildQuery,
  cleanSynopsis,
  decodeRef,
  detectEdition,
  encodeRef,
  extractBaseTitle,
  extractNames,
  formatStatusLabel,
  formatTypeLabel,
  getBaseUrl,
  getSetting,
  normalizeTitleKey,
  normalizeUrl,
  smGetJson,
} from "./helpers";

const CHUNK_SIZE = 500;

interface SmSearchResponse {
  series?: SmSeriesItem[];
}

function buildChapterLinks(
  slug: string,
  edition: string,
  total: number,
  sortOrder: "asc" | "desc",
  title: string,
): Link[] {
  if (total <= 0) return [];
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
    throw new Error("Invalid SenManga link reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
  const slug = ref.slug;
  const sortOrder =
    (await getSetting<string>(providerContext, "chapterSort", "desc")) === "asc"
      ? "asc"
      : "desc";
  const mergeEditions = await getSetting<boolean>(
    providerContext,
    "mergeEditions",
    true,
  );

  const data = await smGetJson<SmSeriesItem>(
    `/api/manga/${encodeURIComponent(slug)}`,
    providerContext,
  );
  if (!data || !data.title) {
    throw new Error(`SenManga failed to load manga ${slug}`);
  }

  const rawTitle = data.title.trim();
  const baseTitle = extractBaseTitle(rawTitle) || rawTitle;
  const poster = normalizeUrl(data.coverUrl || data.cover, baseUrl);
  const image = normalizeUrl(data.backdropUrl, baseUrl) || poster;

  const authors = extractNames(data.authors);
  const artists = extractNames(data.artists || data.artist);
  const creators = Array.from(new Set([...authors, ...artists]));

  const tagSet = new Set<string>([
    formatTypeLabel(data.type),
    "RAW (Japanese)",
  ]);
  if (Array.isArray(data.genres)) {
    for (const g of data.genres) {
      const name = typeof g === "string" ? g.trim() : (g?.name || "").trim();
      if (name && tagSet.size < 12) tagSet.add(name);
    }
  } else if (data.genre) {
    for (const g of data.genre.split(",")) {
      const name = g.trim();
      if (name && tagSet.size < 12) tagSet.add(name);
    }
  }

  const rawYear = Number(data.releasedYear ?? data.released);
  const year = Number.isFinite(rawYear) && rawYear > 1900 ? rawYear : undefined;
  const rawRating = Number(data.rating);
  const rating =
    Number.isFinite(rawRating) && rawRating > 0
      ? rawRating.toFixed(1)
      : undefined;

  const synopsisBody = cleanSynopsis(data.synopsis || data.summary);
  const altName = (data.alt_name || "").trim();
  const synopsisParts: string[] = [];
  if (altName) synopsisParts.push(`Alt Titles: ${altName}`);
  if (synopsisBody) synopsisParts.push(synopsisBody);
  const synopsis =
    synopsisParts.join("\n\n").trim() || "Japanese raw manga from SenManga.";

  const primaryEdition = detectEdition(rawTitle);
  const primaryTotal = Array.isArray(data.chapterList)
    ? data.chapterList.length
    : 0;
  const linkList: Link[] = buildChapterLinks(
    slug,
    primaryEdition,
    primaryTotal,
    sortOrder,
    baseTitle,
  );

  // Merge Colored / B&W variant of the exact same work if present
  if (mergeEditions && baseTitle.length >= 2) {
    try {
      const sr = await smGetJson<SmSearchResponse>(
        `/api/search?${buildQuery([["q", baseTitle]])}`,
        providerContext,
      );
      const baseKey = normalizeTitleKey(baseTitle);
      for (const item of sr?.series || []) {
        const cSlug = (item?.slug || "").trim();
        const cTitle = (item?.title || "").trim();
        if (!cSlug || cSlug === slug) continue;
        if (normalizeTitleKey(extractBaseTitle(cTitle)) !== baseKey) continue;
        const cEd = detectEdition(cTitle);
        if (cEd === primaryEdition) continue;

        const cDetail = await smGetJson<SmSeriesItem>(
          `/api/manga/${encodeURIComponent(cSlug)}`,
          providerContext,
        );
        const cTotal = Array.isArray(cDetail?.chapterList)
          ? cDetail.chapterList.length
          : 0;
        if (cTotal > 0) {
          linkList.push(
            ...buildChapterLinks(cSlug, cEd, cTotal, sortOrder, baseTitle),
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

  const info: Info & {
    status?: string;
    year?: number;
    creator?: string;
  } = {
    title: rawTitle,
    synopsis,
    image,
    poster,
    imdbId: "",
    type: "series",
    tags: Array.from(tagSet),
    cast: creators.length > 0 ? creators : undefined,
    creator: creators.length > 0 ? creators.join(", ") : undefined,
    status: formatStatusLabel(data.status),
    year,
    rating,
    webUrl: `${baseUrl}/${slug}`,
    linkList,
  };

  return info;
};
