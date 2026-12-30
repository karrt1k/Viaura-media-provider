import { Info, Link, ProviderContext } from "../types";
import {
  MANGADEX_SITE_ORIGIN,
  MdChapter,
  MdCollectionResponse,
  MdEntityResponse,
  MdManga,
  MdStatisticsResponse,
  buildQuery,
  cleanDescription,
  decodeRef,
  encodeRef,
  formatLanguageLabel,
  formatStatusLabel,
  formatTypeLabel,
  getCoverUrl,
  getPreferredLanguage,
  getSetting,
  mdGetJson,
  pickLocalizedText,
  pickMangaTitle,
} from "./helpers";

const CHUNK_SIZE = 500;

function extractNumericId(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  return /^\d+$/.test(trimmed) ? trimmed : undefined;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const ref = decodeRef(link);
  if (!ref || !ref.id) {
    throw new Error("Invalid MangaDex link reference");
  }

  const mangaId = ref.id;
  const preferredLang = await getPreferredLanguage(providerContext);
  const sortOrder = (await getSetting<string>(
    providerContext,
    "chapterSort",
    "desc",
  )) === "asc"
    ? "asc"
    : "desc";

  const detailQuery = buildQuery([
    ["includes[]", "cover_art"],
    ["includes[]", "author"],
    ["includes[]", "artist"],
  ]);

  const feedPairs: Array<[string, string | number]> = [
    ["limit", 1],
    ["offset", 0],
    ["includeExternalUrl", 0],
    ["includeEmptyPages", 0],
    ["order[chapter]", sortOrder],
  ];
  if (preferredLang !== "all") {
    feedPairs.push(["translatedLanguage[]", preferredLang]);
  }

  const [detailRes, statsRes, feedRes] = await Promise.allSettled([
    mdGetJson<MdEntityResponse<MdManga>>(
      `/manga/${mangaId}?${detailQuery}`,
      providerContext,
    ),
    mdGetJson<MdStatisticsResponse>(
      `/statistics/manga/${mangaId}`,
      providerContext,
    ),
    mdGetJson<MdCollectionResponse<MdChapter>>(
      `/manga/${mangaId}/feed?${buildQuery(feedPairs)}`,
      providerContext,
    ),
  ]);

  if (detailRes.status !== "fulfilled" || !detailRes.value?.data) {
    throw new Error(`MangaDex failed to load manga ${mangaId}`);
  }

  const manga = detailRes.value.data;
  const attrs = manga.attributes || {};
  const title = pickMangaTitle(attrs) || ref.t || "Untitled";
  const image = getCoverUrl(manga, "512");
  const poster = getCoverUrl(manga, "original") || image;

  const rawDesc = pickLocalizedText(attrs.description, ["en", "ja", "ko"]);
  const synopsis = cleanDescription(rawDesc);

  let rating: string | undefined;
  if (statsRes.status === "fulfilled") {
    const r = statsRes.value?.statistics?.[mangaId]?.rating;
    const score =
      typeof r?.bayesian === "number" && r.bayesian > 0
        ? r.bayesian
        : typeof r?.average === "number" && r.average > 0
          ? r.average
          : 0;
    if (score > 0) {
      rating = score.toFixed(1);
    }
  }

  const authors: string[] = [];
  const castSet = new Set<string>();
  for (const rel of manga.relationships || []) {
    if (
      (rel.type === "author" || rel.type === "artist") &&
      rel.attributes?.name
    ) {
      const name = rel.attributes.name.trim();
      if (name && !castSet.has(name)) {
        castSet.add(name);
        authors.push(name);
      }
    }
  }

  const tagSet = new Set<string>();
  const typeLabel = formatTypeLabel(attrs.originalLanguage);
  if (typeLabel) tagSet.add(typeLabel);
  const statusLabel = formatStatusLabel(attrs.status);
  if (statusLabel) tagSet.add(statusLabel);
  if (attrs.year) tagSet.add(String(attrs.year));
  if (attrs.publicationDemographic) {
    const d = attrs.publicationDemographic;
    tagSet.add(d.charAt(0).toUpperCase() + d.slice(1));
  }
  for (const tag of attrs.tags || []) {
    const name = pickLocalizedText(tag.attributes?.name, ["en"]);
    if (name && tagSet.size < 14) {
      tagSet.add(name);
    }
  }

  let effectiveLang = preferredLang;
  let totalReadable =
    feedRes.status === "fulfilled" ? Number(feedRes.value?.total || 0) : 0;
  let firstChapter =
    feedRes.status === "fulfilled" ? feedRes.value?.data?.[0] : undefined;

  // Fallback to all languages if preferred language has 0 readable chapters on MangaDex
  if (totalReadable === 0 && preferredLang !== "all") {
    try {
      const fbFeed = await mdGetJson<MdCollectionResponse<MdChapter>>(
        `/manga/${mangaId}/feed?${buildQuery([
          ["limit", 1],
          ["offset", 0],
          ["includeExternalUrl", 0],
          ["includeEmptyPages", 0],
          ["order[chapter]", sortOrder],
        ])}`,
        providerContext,
      );
      totalReadable = Number(fbFeed?.total || 0);
      firstChapter = fbFeed?.data?.[0];
      if (totalReadable > 0) {
        effectiveLang = "all";
      }
    } catch {
      // Keep 0 chapters cleanly
    }
  }

  const linkList: Link[] = [];
  const langLabel = formatLanguageLabel(effectiveLang);

  if (totalReadable === 1 && firstChapter?.id && !firstChapter.attributes?.externalUrl) {
    const chNum = firstChapter.attributes?.chapter;
    const chTitle = firstChapter.attributes?.title?.trim();
    const label = chNum
      ? chTitle
        ? `Ch. ${chNum}: ${chTitle}`
        : `Chapter ${chNum}`
      : chTitle || "Oneshot";
    linkList.push({
      title: `Read ${label} (${langLabel})`,
      quality: "Image",
      directLinks: [
        {
          title: label,
          link: encodeRef({
            k: "c",
            id: firstChapter.id,
            t: label,
            p: firstChapter.attributes?.pages,
          }),
          type: "movie",
          image,
        },
      ],
    });
  } else if (totalReadable > 0) {
    const batches = Math.ceil(totalReadable / CHUNK_SIZE);
    for (let i = 0; i < batches; i++) {
      const offset = i * CHUNK_SIZE;
      const start = offset + 1;
      const end = Math.min(totalReadable, offset + CHUNK_SIZE);
      const batchTitle =
        batches === 1
          ? `Chapters • ${langLabel} (${totalReadable})`
          : `Chapters • ${langLabel} (Part ${i + 1}: ${start}–${end} of ${totalReadable})`;
      linkList.push({
        title: batchTitle,
        episodesLink: encodeRef({
          k: "l",
          id: mangaId,
          lang: effectiveLang,
          offset,
          limit: CHUNK_SIZE,
          order: sortOrder,
          t: title,
        }),
      });
    }
  } else {
    linkList.push({
      title: "No readable chapters hosted on MangaDex",
      directLinks: [],
    });
  }

  const malId = extractNumericId(attrs.links?.mal);
  const anilistId = extractNumericId(attrs.links?.al);

  return {
    title,
    synopsis:
      synopsis ||
      (totalReadable === 0
        ? "This title currently has no directly hosted chapters on MangaDex (may only be linked externally)."
        : "No synopsis available."),
    image,
    poster,
    imdbId: "",
    malId,
    anilistId,
    type: "series",
    tags: tagSet.size > 0 ? Array.from(tagSet) : undefined,
    cast: authors.length > 0 ? authors : undefined,
    rating,
    webUrl: `${MANGADEX_SITE_ORIGIN}/title/${mangaId}`,
    linkList,
  };
};
