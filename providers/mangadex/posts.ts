import { Post, ProviderContext } from "../types";
import {
  MdCollectionResponse,
  MdManga,
  appendQuery,
  buildQuery,
  encodeRef,
  formatStatusLabel,
  formatTypeLabel,
  getContentRatings,
  getCoverUrl,
  getPreferredLanguage,
  mdGetJson,
  pickMangaTitle,
} from "./helpers";

const PAGE_LIMIT = 24;

function mapMangaListToPosts(items: MdManga[] | undefined): Post[] {
  if (!Array.isArray(items)) return [];
  const posts: Post[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);

    const title = pickMangaTitle(item.attributes);
    const image = getCoverUrl(item, "512");
    const typeLabel = formatTypeLabel(item.attributes?.originalLanguage);
    const statusLabel = formatStatusLabel(item.attributes?.status);
    const year = item.attributes?.year ? String(item.attributes.year) : "";

    const tagParts: string[] = [];
    if (statusLabel) tagParts.push(statusLabel);
    if (year) tagParts.push(year);
    if (item.attributes?.lastChapter) {
      tagParts.push(`Ch. ${item.attributes.lastChapter}`);
    }

    posts.push({
      title,
      link: encodeRef({ k: "m", id: item.id, t: title }),
      image,
      tag: tagParts.length > 0 ? tagParts.join(" • ") : undefined,
      cornerTag: typeLabel,
    });
  }

  return posts;
}

export const getPosts = async function ({
  filter,
  page,
  providerValue,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const p = Math.max(1, page || 1);
  const offset = (p - 1) * PAGE_LIMIT;
  const baseFilter = filter || "/manga?order[followedCount]=desc";
  const ratings = await getContentRatings(providerContext);
  const lang = await getPreferredLanguage(providerContext);

  const pairs: Array<[string, string | number]> = [
    ["limit", PAGE_LIMIT],
    ["offset", offset],
    ["includes[]", "cover_art"],
    ["hasAvailableChapters", "true"],
  ];
  for (const r of ratings) {
    pairs.push(["contentRating[]", r]);
  }
  if (lang !== "all") {
    pairs.push(["availableTranslatedLanguage[]", lang]);
  }

  const queryPath = appendQuery(baseFilter, buildQuery(pairs));
  const data = await mdGetJson<MdCollectionResponse<MdManga>>(
    queryPath,
    providerContext,
    signal,
  );
  return mapMangaListToPosts(data?.data);
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  providerValue,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  void providerValue;
  const q = (searchQuery || "").trim();
  if (!q) return [];
  const p = Math.max(1, page || 1);
  const offset = (p - 1) * PAGE_LIMIT;
  const ratings = await getContentRatings(providerContext);

  const pairs: Array<[string, string | number]> = [
    ["title", q],
    ["limit", PAGE_LIMIT],
    ["offset", offset],
    ["includes[]", "cover_art"],
    ["order[relevance]", "desc"],
  ];
  for (const r of ratings) {
    pairs.push(["contentRating[]", r]);
  }

  const data = await mdGetJson<MdCollectionResponse<MdManga>>(
    `/manga?${buildQuery(pairs)}`,
    providerContext,
    signal,
  );
  return mapMangaListToPosts(data?.data);
};
