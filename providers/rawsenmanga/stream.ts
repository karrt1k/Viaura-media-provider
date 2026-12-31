import { ProviderContext, Stream } from "../types";
import {
  MANGA_IMAGE_ACCEPT,
  SENMANGA_UA,
  decodeRef,
  filterPageUrls,
  getBaseUrl,
  normalizeUrl,
  smGetJson,
} from "./helpers";

interface SmReadResponse {
  pages?: Array<string | { url?: string; src?: string }>;
  images?: Array<string | { url?: string; src?: string }>;
}

export const getStream = async function ({
  link,
  type,
  signal,
  providerContext,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  void type;
  const ref = decodeRef(link);
  if (!ref || !ref.slug || !ref.ch) {
    throw new Error("Invalid SenManga chapter reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
  const data = await smGetJson<SmReadResponse>(
    `/api/read/${encodeURIComponent(ref.slug)}/${encodeURIComponent(ref.ch)}`,
    providerContext,
    signal,
  );

  const rawList = Array.isArray(data?.pages)
    ? data.pages
    : Array.isArray(data?.images)
      ? data.images
      : [];

  const urls = filterPageUrls(
    rawList
      .map((item) =>
        typeof item === "string"
          ? normalizeUrl(item, baseUrl)
          : normalizeUrl(item?.url || item?.src, baseUrl),
      )
      .filter(Boolean),
  );

  if (urls.length === 0) {
    throw new Error("SenManga returned no readable page images for this chapter");
  }

  const headers = {
    "User-Agent": SENMANGA_UA,
    Referer: `${baseUrl}/`,
    Accept: MANGA_IMAGE_ACCEPT,
  };

  return urls.map((url, idx) => ({
    server: `Page ${idx + 1}`,
    link: url,
    type: "image",
    quality: /\.webp(?:\?|$)/i.test(url)
      ? "WebP"
      : /\.avif(?:\?|$)/i.test(url)
        ? "AVIF"
        : "Original",
    headers,
  }));
};
