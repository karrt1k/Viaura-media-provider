import { ProviderContext, Stream } from "../types";
import {
  MANGADEX_SITE_ORIGIN,
  MANGADEX_UA,
  MANGA_IMAGE_ACCEPT,
  MdAtHomeResponse,
  decodeRef,
  getSetting,
  mdGetJson,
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
  if (!ref || !ref.id) {
    throw new Error("Invalid MangaDex chapter reference");
  }

  // Default to Data Saver (~10x less bandwidth, crisp WebP/JPEG on mobile screens).
  const preferredQuality = await getSetting<string>(
    providerContext,
    "imageQuality",
    "data-saver",
  );

  const atHome = await mdGetJson<MdAtHomeResponse>(
    `/at-home/server/${ref.id}`,
    providerContext,
    signal,
  );

  const baseUrl = (atHome?.baseUrl || "").replace(/\/+$/, "");
  const hash = atHome?.chapter?.hash || "";
  const fullPages = Array.isArray(atHome?.chapter?.data)
    ? atHome.chapter!.data!
    : [];
  const saverPages = Array.isArray(atHome?.chapter?.dataSaver)
    ? atHome.chapter!.dataSaver!
    : [];

  const wantOriginal = preferredQuality === "data";
  const mode = wantOriginal
    ? fullPages.length > 0
      ? "data"
      : "data-saver"
    : saverPages.length > 0
      ? "data-saver"
      : "data";
  const files = mode === "data-saver" ? saverPages : fullPages;

  if (!baseUrl || !hash || files.length === 0) {
    throw new Error("MangaDex returned no readable page images for this chapter");
  }

  const qualityLabel = mode === "data-saver" ? "Data Saver" : "Original";
  const headers = {
    "User-Agent": MANGADEX_UA,
    Referer: `${MANGADEX_SITE_ORIGIN}/`,
    Accept: MANGA_IMAGE_ACCEPT,
  };

  return files.map((fileName, idx) => ({
    server: `Page ${idx + 1}`,
    link: `${baseUrl}/${mode}/${hash}/${fileName}`,
    type: "image",
    quality: qualityLabel,
    headers,
  }));
};
