import { ProviderContext, Stream } from "../types";
import {
  MANGADOT_UA,
  MANGA_IMAGE_ACCEPT,
  MdImageItem,
  decodeRef,
  filterPageUrls,
  getBaseUrl,
  mdotGetJson,
  toAbsoluteUrl,
} from "./helpers";

interface MdImagesResponse {
  images?: MdImageItem[];
  source?: string;
}

function detectQualityLabel(url: string): string {
  if (/\.avif(?:\?|$)/i.test(url)) return "AVIF (Optimized)";
  if (/\.webp(?:\?|$)/i.test(url)) return "WebP (Optimized)";
  return "Original";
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
  if (!ref || !Number.isFinite(ref.id)) {
    throw new Error("Invalid MangaDot chapter reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
  const src = ref.s === "chapter" ? "chapter" : "user";
  const primaryPath =
    src === "user"
      ? `/api/uploads/${ref.id}/images`
      : `/api/chapters/${ref.id}/images`;
  const fallbackPath =
    src === "user"
      ? `/api/chapters/${ref.id}/images`
      : `/api/uploads/${ref.id}/images`;

  let res: MdImagesResponse | null = null;
  let usedSrc = src;
  try {
    res = await mdotGetJson<MdImagesResponse>(
      primaryPath,
      providerContext,
      signal,
    );
  } catch {
    res = await mdotGetJson<MdImagesResponse>(
      fallbackPath,
      providerContext,
      signal,
    );
    usedSrc = src === "user" ? "chapter" : "user";
  }

  const rawUrls = (res?.images || [])
    .map((img) => toAbsoluteUrl(img?.url, baseUrl))
    .filter(Boolean);
  const urls = filterPageUrls(rawUrls);

  if (urls.length === 0) {
    throw new Error("MangaDot returned no readable page images for this chapter");
  }

  const headers = {
    "User-Agent": MANGADOT_UA,
    Referer: `${baseUrl}/chapter/${ref.id}?source=${usedSrc}`,
    Accept: MANGA_IMAGE_ACCEPT,
  };

  return urls.map((url, idx) => ({
    server: `Page ${idx + 1}`,
    link: url,
    type: "image",
    quality: detectQualityLabel(url),
    headers,
  }));
};
