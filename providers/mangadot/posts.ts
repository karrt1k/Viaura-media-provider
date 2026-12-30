import { Post, ProviderContext } from "../types";
import {
  MdSearchItem,
  appendQuery,
  buildQuery,
  encodeRef,
  formatOriginLabel,
  getBaseUrl,
  getContentRatingParam,
  mdotGetJson,
  toThumbUrl,
} from "./helpers";

const PAGE_LIMIT = 24;

interface MdSearchResponse {
  manga_list?: MdSearchItem[];
}

function mapItemsToPosts(
  items: MdSearchItem[] | undefined,
  baseUrl: string,
): Post[] {
  if (!Array.isArray(items)) return [];
  const out: Post[] = [];
  const seen = new Set<number>();

  for (const item of items) {
    if (!item || !Number.isFinite(Number(item.id))) continue;
    const id = Number(item.id);
    if (seen.has(id)) continue;
    seen.add(id);

    const title = (
      item.title ||
      item.title_romanized ||
      item.title_native ||
      "Untitled"
    ).trim();
    const image = toThumbUrl(item.photo, baseUrl, "320");
    const typeLabel = formatOriginLabel(item.country_of_origin);
    const parts: string[] = [];
    if (item.status) parts.push(item.status);
    if (item.year) parts.push(String(item.year));
    if (item.latest_chapter_number) {
      parts.push(`Ch. ${item.latest_chapter_number}`);
    } else if (item.chapter_count) {
      parts.push(`${item.chapter_count} ch`);
    }

    out.push({
      title,
      link: encodeRef({ k: "m", id, t: title }),
      image,
      tag: parts.length > 0 ? parts.join(" • ") : undefined,
      cornerTag: item.is_longstrip ? "Webtoon" : typeLabel,
    });
  }
  return out;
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
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const contentRating = await getContentRatingParam(providerContext);
  const baseFilter = filter || "/api/search?sortBy=popular&sortOrder=desc";

  const extra = buildQuery([
    ["page", p],
    ["limit", PAGE_LIMIT],
    ["content_rating", contentRating || undefined],
  ]);
  const res = await mdotGetJson<MdSearchResponse>(
    appendQuery(baseFilter, extra),
    providerContext,
    signal,
  );
  return mapItemsToPosts(res?.manga_list, baseUrl);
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
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const contentRating = await getContentRatingParam(providerContext);

  const qs = buildQuery([
    ["search", q],
    ["page", p],
    ["limit", PAGE_LIMIT],
    ["content_rating", contentRating || undefined],
  ]);
  const res = await mdotGetJson<MdSearchResponse>(
    `/api/search?${qs}`,
    providerContext,
    signal,
  );
  return mapItemsToPosts(res?.manga_list, baseUrl);
};
