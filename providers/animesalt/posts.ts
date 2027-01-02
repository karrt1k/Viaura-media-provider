import { Post, ProviderContext } from "../types";
import {
  buildPaginatedUrl,
  fetchHtml,
  getBaseUrl,
  parseArticlePosts,
} from "./helpers";

export const getPosts = async function ({
  filter,
  page,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const baseUrl = await getBaseUrl(providerContext);
  const url = buildPaginatedUrl(baseUrl, filter || "/", page || 1);
  const html = await fetchHtml(url, providerContext, `${baseUrl}/`, false, signal);
  return parseArticlePosts(html, baseUrl, providerContext);
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const q = (searchQuery || "").trim();
  if (!q) return [];
  const baseUrl = await getBaseUrl(providerContext);
  const p = Math.max(1, page || 1);
  const url =
    p === 1
      ? `${baseUrl}/?s=${encodeURIComponent(q)}`
      : `${baseUrl}/page/${p}/?s=${encodeURIComponent(q)}`;
  const html = await fetchHtml(url, providerContext, `${baseUrl}/`, false, signal);
  return parseArticlePosts(html, baseUrl, providerContext);
};
