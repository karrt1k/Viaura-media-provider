import { Info, Link, ProviderContext } from "../types";
import {
  MANGADEX_SITE_ORIGIN,
  MdCollectionResponse,
  MdEntityResponse,
  MdManga,
  MdStatisticsResponse,
  buildQuery,
  cleanDescription,
  collectReadableLanguageCounts,
  decodeRef,
  detectMangaEdition,
  encodeRef,
  extractBaseMangaTitle,
  formatLanguageLabel,
  formatStatusLabel,
  formatTypeLabel,
  getCoverUrl,
  getPreferredLanguage,
  getSetting,
  mdGetJson,
  normalizeTitleKey,
  pickLocalizedText,
  pickMangaTitle,
} from "./helpers";

const CHUNK_SIZE = 500;

function extractNumericId(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  return /^\d+$/.test(trimmed) ? trimmed : undefined;
}

function getAuthors(manga: MdManga): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const rel of manga.relationships || []) {
    if (
      (rel.type === "author" || rel.type === "artist") &&
      rel.attributes?.name
    ) {
      const name = rel.attributes.name.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
  }
  return out;
}

function isSameOriginalManga(primary: MdManga, candidate: MdManga): boolean {
  const titleA = extractBaseMangaTitle(pickMangaTitle(primary.attributes));
  const titleB = extractBaseMangaTitle(pickMangaTitle(candidate.attributes));
  const keyA = normalizeTitleKey(titleA);
  const keyB = normalizeTitleKey(titleB);
  if (!keyA || keyA !== keyB) return false;

  const spinOffRe =
    /\b(?:gaiden|spin[\s-]?off|side\s*story|anthology|doujinshi|4[\s-]?koma|chibi|parody|light\s*novel|web\s*novel)\b/i;
  if (
    spinOffRe.test(pickMangaTitle(primary.attributes)) !==
    spinOffRe.test(pickMangaTitle(candidate.attributes))
  ) {
    return false;
  }

  const authorsA = getAuthors(primary).map(normalizeTitleKey).filter(Boolean);
  const authorsB = getAuthors(candidate).map(normalizeTitleKey).filter(Boolean);
  if (authorsA.length > 0 && authorsB.length > 0) {
    const setA = new Set(authorsA);
    if (!authorsB.some((a) => setA.has(a))) return false;
  }
  return true;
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
  const mergeEditions = await getSetting<boolean>(
    providerContext,
    "mergeEditions",
    true,
  );
  const preferredEdition = await getSetting<string>(
    providerContext,
    "preferredEdition",
    "auto",
  );
  const sortOrder =
    (await getSetting<string>(providerContext, "chapterSort", "desc")) === "asc"
      ? "asc"
      : "desc";

  const detailQuery = buildQuery([
    ["includes[]", "cover_art"],
    ["includes[]", "author"],
    ["includes[]", "artist"],
  ]);

  const [detailRes, statsRes] = await Promise.allSettled([
    mdGetJson<MdEntityResponse<MdManga>>(
      `/manga/${mangaId}?${detailQuery}`,
      providerContext,
    ),
    mdGetJson<MdStatisticsResponse>(
      `/statistics/manga/${mangaId}`,
      providerContext,
    ),
  ]);

  if (detailRes.status !== "fulfilled" || !detailRes.value?.data) {
    throw new Error(`MangaDex failed to load manga ${mangaId}`);
  }

  const manga = detailRes.value.data;
  const attrs = manga.attributes || {};
  const rawTitle = pickMangaTitle(attrs) || ref.t || "Untitled";
  const baseTitle = extractBaseMangaTitle(rawTitle) || rawTitle;
  const cover512 = getCoverUrl(manga, "512");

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

  const authors = getAuthors(manga);
  const statusLabel = formatStatusLabel(attrs.status);
  const typeLabel = formatTypeLabel(attrs.originalLanguage);

  const tagSet = new Set<string>();
  if (typeLabel) tagSet.add(typeLabel);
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

  // ---- Gather primary + linked Colored / Monochrome editions ----
  const editionEntries: Array<{ manga: MdManga; edition: string }> = [
    {
      manga,
      edition: detectMangaEdition(rawTitle, attrs.tags),
    },
  ];

  if (mergeEditions) {
    const seenIds = new Set<string>([manga.id]);
    const relIds: Array<{ id: string; related: string }> = [];
    for (const rel of manga.relationships || []) {
      if (
        rel.type === "manga" &&
        (rel.related === "colored" || rel.related === "monochrome") &&
        rel.id &&
        !seenIds.has(rel.id)
      ) {
        seenIds.add(rel.id);
        relIds.push({ id: rel.id, related: rel.related });
      }
    }

    const extraCandidates: Array<{ manga: MdManga; relatedHint?: string }> = [];
    if (relIds.length > 0) {
      try {
        const pairs: Array<[string, string | number]> = [
          ["limit", 4],
          ["includes[]", "cover_art"],
          ["includes[]", "author"],
          ["includes[]", "artist"],
        ];
        for (const r of relIds.slice(0, 3)) {
          pairs.push(["ids[]", r.id]);
        }
        const relRes = await mdGetJson<MdCollectionResponse<MdManga>>(
          `/manga?${buildQuery(pairs)}`,
          providerContext,
        );
        const hintMap = new Map(relIds.map((r) => [r.id, r.related]));
        for (const item of relRes?.data || []) {
          if (item?.id) {
            extraCandidates.push({
              manga: item,
              relatedHint: hintMap.get(item.id),
            });
          }
        }
      } catch {
        // Proceed cleanly with primary title
      }
    } else if (baseTitle.length >= 2) {
      // Fallback search when MangaDex hasn't wired colored/monochrome relationship tags yet
      try {
        const searchRes = await mdGetJson<MdCollectionResponse<MdManga>>(
          `/manga?${buildQuery([
            ["title", baseTitle],
            ["limit", 6],
            ["includes[]", "cover_art"],
            ["includes[]", "author"],
            ["includes[]", "artist"],
            ["order[relevance]", "desc"],
          ])}`,
          providerContext,
        );
        for (const item of searchRes?.data || []) {
          if (
            item?.id &&
            !seenIds.has(item.id) &&
            isSameOriginalManga(manga, item)
          ) {
            seenIds.add(item.id);
            extraCandidates.push({ manga: item });
          }
        }
      } catch {
        // Proceed cleanly with primary title
      }
    }

    const usedEditions = new Set<string>([editionEntries[0].edition]);
    for (const c of extraCandidates) {
      const cTitle = pickMangaTitle(c.manga.attributes);
      let ed = detectMangaEdition(
        cTitle,
        c.manga.attributes?.tags,
        c.relatedHint,
      );
      if (usedEditions.has(ed)) {
        if (c.relatedHint === "colored") {
          ed = `Colored (${editionEntries.length})`;
        } else {
          continue;
        }
      }
      usedEditions.add(ed);
      editionEntries.push({ manga: c.manga, edition: ed });
      if (editionEntries.length >= 3) break;
    }
  }

  // Sort editions according to user preference (default: Black & White / Standard first)
  const isColoredEd = (ed: string) => /colou?r/i.test(ed);
  editionEntries.sort((a, b) => {
    const ac = isColoredEd(a.edition);
    const bc = isColoredEd(b.edition);
    if (ac === bc) return 0;
    if (preferredEdition === "colored") return ac ? -1 : 1;
    return ac ? 1 : -1;
  });

  // ---- Count readable chapters per language for each edition ----
  const linkList: Link[] = [];
  let totalReadableAcrossAll = 0;

  for (const entry of editionEntries) {
    const langCounts = await collectReadableLanguageCounts(
      entry.manga,
      preferredLang,
      providerContext,
      editionEntries.length > 1 ? 6 : 8,
    );
    for (const lc of langCounts) {
      totalReadableAcrossAll += lc.count;
      const langLabel = formatLanguageLabel(lc.code);
      const batches = Math.ceil(lc.count / CHUNK_SIZE);
      for (let i = 0; i < batches; i++) {
        const offset = i * CHUNK_SIZE;
        const start = offset + 1;
        const end = Math.min(lc.count, offset + CHUNK_SIZE);
        const quality =
          batches === 1
            ? `${langLabel} (${lc.count} ch)`
            : `${langLabel} (Ch ${start}–${end})`;

        // Viaura MediaDetailGrouping maps:
        //   link.title   -> Edition picker ("Black & White" / "Official Colored")
        //   link.quality -> Language picker ("English (763 ch)" / "Hindi (12 ch)")
        linkList.push({
          title: entry.edition,
          quality,
          episodesLink: encodeRef({
            k: "l",
            id: entry.manga.id,
            lang: lc.code,
            offset,
            limit: CHUNK_SIZE,
            order: sortOrder,
            t: baseTitle,
            ed: entry.edition,
          }),
        });
      }
    }
  }

  if (linkList.length === 0) {
    linkList.push({
      title: "No readable chapters hosted on MangaDex",
      directLinks: [],
    });
  }

  const malId = extractNumericId(attrs.links?.mal);
  const anilistId = extractNumericId(attrs.links?.al);

  // Include extra metadata fields supported by Viaura MediaDetailPage (status, year, creator)
  const info: Info & { status?: string; year?: number; creator?: string } = {
    title: editionEntries.length > 1 ? baseTitle : rawTitle,
    synopsis:
      synopsis ||
      (totalReadableAcrossAll === 0
        ? "This title currently has no directly hosted chapters on MangaDex (may only be linked externally)."
        : "No synopsis available."),
    image: cover512,
    poster: cover512,
    imdbId: "",
    malId,
    anilistId,
    type: "series",
    tags: tagSet.size > 0 ? Array.from(tagSet) : undefined,
    cast: authors.length > 0 ? authors : undefined,
    creator: authors.length > 0 ? authors.join(", ") : undefined,
    status: statusLabel || undefined,
    year: typeof attrs.year === "number" && attrs.year > 0 ? attrs.year : undefined,
    rating,
    webUrl: `${MANGADEX_SITE_ORIGIN}/title/${mangaId}`,
    linkList,
  };

  return info;
};
