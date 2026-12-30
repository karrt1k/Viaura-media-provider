import { Info, Link, Post, ProviderContext } from "../types";
import {
  MdMangaDetail,
  MdSearchItem,
  buildQuery,
  decodeRef,
  detectMangaEdition,
  encodeRef,
  extractBaseMangaTitle,
  formatLanguageLabel,
  formatOriginLabel,
  formatRatingScore,
  getBaseUrl,
  getPreferredLanguage,
  getSetting,
  isSameOriginalWork,
  mdotGetJson,
  parseNameList,
  prioritizeLanguages,
  toAbsoluteUrl,
  toThumbUrl,
} from "./helpers";

interface MdDetailResponse {
  manga?: MdMangaDetail;
  total_chapters?: number;
}

interface MdSearchResponse {
  manga_list?: MdSearchItem[];
}

interface MdSuggestionsResponse {
  suggestions?: MdSearchItem[];
}

function getEditionSortRank(
  edition: string,
  preferredEdition: string,
): number {
  const isColored = /colou?r/i.test(edition);
  if (preferredEdition === "colored") {
    if (/official/i.test(edition)) return 0;
    if (isColored) return 1;
    return 2;
  }
  if (!isColored) return 0;
  if (/official/i.test(edition)) return 1;
  return 2;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const ref = decodeRef(link);
  if (!ref || !Number.isFinite(ref.id)) {
    throw new Error("Invalid MangaDot link reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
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

  const [detailRes, suggRes] = await Promise.allSettled([
    mdotGetJson<MdDetailResponse>(`/api/manga/${mangaId}`, providerContext),
    mdotGetJson<MdSuggestionsResponse>(
      `/api/manga/${mangaId}/suggestions`,
      providerContext,
    ),
  ]);

  if (detailRes.status !== "fulfilled" || !detailRes.value?.manga) {
    throw new Error(`MangaDot failed to load manga ${mangaId}`);
  }

  const manga = detailRes.value.manga;
  const rawTitle = (
    manga.title ||
    manga.title_romanized ||
    manga.title_native ||
    ref.t ||
    "Untitled"
  ).trim();
  const baseTitle = extractBaseMangaTitle(rawTitle) || rawTitle;

  const poster = toThumbUrl(manga.photo, baseUrl, "640");
  const banner = manga.banner_image
    ? toAbsoluteUrl(manga.banner_image, baseUrl)
    : poster;

  const authors = parseNameList(manga.authors);
  const artists = parseNameList(manga.artists);
  const creators = Array.from(new Set([...authors, ...artists]));

  const tagSet = new Set<string>();
  const originLabel = formatOriginLabel(manga.country_of_origin);
  if (originLabel) tagSet.add(originLabel);
  if (manga.is_longstrip) tagSet.add("Webtoon");
  for (const g of manga.genres || []) {
    const clean = String(g || "").trim();
    if (clean && tagSet.size < 12) tagSet.add(clean);
  }

  // ---- Merge Colored & Black/White editions of the exact same title ----
  const editionEntries: Array<{ manga: MdMangaDetail; edition: string }> = [
    {
      manga,
      edition: detectMangaEdition(rawTitle, manga.is_longstrip),
    },
  ];
  const mergedIds = new Set<number>([mangaId]);

  if (mergeEditions && baseTitle.length >= 2) {
    const candidates = new Map<number, MdSearchItem>();
    try {
      const sRes = await mdotGetJson<MdSearchResponse>(
        `/api/search?${buildQuery([
          ["search", baseTitle],
          ["limit", 10],
        ])}`,
        providerContext,
      );
      for (const item of sRes?.manga_list || []) {
        if (item?.id && !mergedIds.has(Number(item.id))) {
          candidates.set(Number(item.id), item);
        }
      }
    } catch {
      // Keep primary cleanly
    }

    if (suggRes.status === "fulfilled") {
      for (const item of suggRes.value?.suggestions || []) {
        if (item?.id && !mergedIds.has(Number(item.id))) {
          candidates.set(Number(item.id), item);
        }
      }
    }

    const matchingIds: number[] = [];
    for (const [cid, item] of candidates) {
      const cTitle = (item.title || item.title_romanized || "").trim();
      if (isSameOriginalWork(baseTitle, cTitle)) {
        matchingIds.push(cid);
      }
      if (matchingIds.length >= 3) break;
    }

    if (matchingIds.length > 0) {
      const settled = await Promise.allSettled(
        matchingIds.map((cid) =>
          mdotGetJson<MdDetailResponse>(`/api/manga/${cid}`, providerContext),
        ),
      );
      const usedEditions = new Set<string>([editionEntries[0].edition]);
      for (const r of settled) {
        if (r.status !== "fulfilled" || !r.value?.manga) continue;
        const m = r.value.manga;
        const mId = Number(m.id);
        if (mergedIds.has(mId)) continue;
        const mTitle = (m.title || m.title_romanized || "").trim();
        let ed = detectMangaEdition(mTitle, m.is_longstrip);
        if (usedEditions.has(ed)) continue;
        usedEditions.add(ed);
        mergedIds.add(mId);
        editionEntries.push({ manga: m, edition: ed });
      }
    }
  }

  editionEntries.sort(
    (a, b) =>
      getEditionSortRank(a.edition, preferredEdition) -
      getEditionSortRank(b.edition, preferredEdition),
  );

  // ---- Build side-by-side Edition (link.title) + Language (link.quality) pickers ----
  const linkList: Link[] = [];
  for (const entry of editionEntries) {
    const langs = prioritizeLanguages(
      entry.manga.chapter_languages,
      preferredLang,
      editionEntries.length > 1 ? 10 : 14,
    );
    if (langs.length === 0) {
      if ((entry.manga.chapter_count ?? 0) > 0) {
        linkList.push({
          title: entry.edition,
          quality: "All Languages",
          episodesLink: encodeRef({
            k: "l",
            id: Number(entry.manga.id),
            lang: "all",
            order: sortOrder,
            ed: entry.edition,
            t: baseTitle,
          }),
        });
      }
      continue;
    }

    for (const langCode of langs) {
      linkList.push({
        title: entry.edition,
        quality: formatLanguageLabel(langCode),
        episodesLink: encodeRef({
          k: "l",
          id: Number(entry.manga.id),
          lang: langCode,
          order: sortOrder,
          ed: entry.edition,
          t: baseTitle,
        }),
      });
    }
  }

  if (linkList.length === 0) {
    linkList.push({
      title: "No readable chapters available",
      directLinks: [],
    });
  }

  const recommendations: Post[] = [];
  if (suggRes.status === "fulfilled") {
    for (const s of suggRes.value?.suggestions || []) {
      const sid = Number(s?.id);
      if (!sid || mergedIds.has(sid)) continue;
      const st = (s.title || s.title_romanized || "").trim();
      if (!st) continue;
      recommendations.push({
        title: st,
        link: encodeRef({ k: "m", id: sid, t: st }),
        image: toThumbUrl(s.photo, baseUrl, "320"),
        tag: s.status || undefined,
      });
      if (recommendations.length >= 12) break;
    }
  }

  const info: Info & {
    status?: string;
    year?: number;
    creator?: string;
    recommendations?: Post[];
  } = {
    title: editionEntries.length > 1 ? baseTitle : rawTitle,
    synopsis: (manga.description || "No synopsis available.").trim(),
    image: banner,
    poster,
    imdbId: "",
    malId: manga.mal_id ? String(manga.mal_id) : undefined,
    anilistId: manga.anilist_id ? String(manga.anilist_id) : undefined,
    type: "series",
    tags: tagSet.size > 0 ? Array.from(tagSet) : undefined,
    cast: creators.length > 0 ? creators : undefined,
    creator: creators.length > 0 ? creators.join(", ") : undefined,
    status: manga.status || undefined,
    year: typeof manga.year === "number" && manga.year > 0 ? manga.year : undefined,
    rating: formatRatingScore(manga.avg_rating, manga.rating),
    recommendations: recommendations.length > 0 ? recommendations : undefined,
    webUrl: `${baseUrl}/manga/${mangaId}`,
    linkList,
  };

  return info;
};
