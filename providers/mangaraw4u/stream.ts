import { ProviderContext, Stream } from "../types";
import {
  MANGARAW4U_UA,
  MANGA_IMAGE_ACCEPT,
  decodeRef,
  filterPageUrls,
  getBaseUrl,
  mr4uGetHtml,
  pickImageUrl,
} from "./helpers";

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
    throw new Error("Invalid MangaRaw4u chapter reference");
  }

  const baseUrl = await getBaseUrl(providerContext);
  const chapterUrl = `${baseUrl}/manga/${ref.slug}/${ref.ch}`;
  const html = await mr4uGetHtml(chapterUrl, providerContext, signal);
  const $ = providerContext.cheerio.load(html);

  const rawUrls: string[] = [];
  // Primary reader images (first few use src, rest use data-src with inline SVG placeholder)
  const selectors = [
    ".reader-images img",
    ".reader-content img",
    ".chapter-images img",
    ".chapter-content img",
    "img[alt*='Page ']",
  ];

  for (const sel of selectors) {
    const matched = $(sel);
    if (matched.length === 0) continue;
    matched.each((_, el) => {
      const u = pickImageUrl(
        ($(el).attr() || {}) as Record<string, string | undefined>,
        baseUrl,
      );
      if (u) rawUrls.push(u);
    });
    if (rawUrls.length > 0) break;
  }

  // Fallback: collect all non-cover lazy/real images if template classes ever change
  if (rawUrls.length === 0) {
    $("img").each((_, el) => {
      const attrs = ($(el).attr() || {}) as Record<string, string | undefined>;
      const u = pickImageUrl(attrs, baseUrl);
      if (u && /\/images\/|jfim|chapter/i.test(u)) rawUrls.push(u);
    });
  }

  const urls = filterPageUrls(rawUrls);
  if (urls.length === 0) {
    throw new Error("MangaRaw4u returned no readable page images for this chapter");
  }

  const headers = {
    "User-Agent": MANGARAW4U_UA,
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
