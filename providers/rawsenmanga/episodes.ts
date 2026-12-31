import { EpisodeLink, ProviderContext } from "../types";
import {
  SmChapterItem,
  SmSeriesItem,
  decodeRef,
  encodeRef,
  getSetting,
  smGetJson,
} from "./helpers";

function chapterNum(ch: SmChapterItem): number {
  const n = Number(ch.number ?? ch.chapter ?? ch.slug);
  return Number.isFinite(n) ? n : -1;
}

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef(url);
  if (!ref || !ref.slug) return [];

  const sortOrder =
    ref.order ||
    ((await getSetting<string>(providerContext, "chapterSort", "desc")) ===
    "asc"
      ? "asc"
      : "desc");
  const dedupe = await getSetting<boolean>(
    providerContext,
    "dedupeChapters",
    true,
  );
  const offset = Math.max(0, ref.offset || 0);
  const limit = Math.min(500, Math.max(1, ref.limit || 500));

  const data = await smGetJson<SmSeriesItem>(
    `/api/manga/${encodeURIComponent(ref.slug)}`,
    providerContext,
  );
  const raw = Array.isArray(data?.chapterList) ? data.chapterList : [];
  if (raw.length === 0) return [];

  const seen = new Set<string>();
  const cleaned: SmChapterItem[] = [];
  for (const ch of raw) {
    const chSlug = String(ch?.url ?? ch?.slug ?? ch?.number ?? "").trim();
    if (!chSlug) continue;
    const key = String(ch?.number ?? ch?.chapter ?? chSlug).trim();
    if (dedupe && seen.has(key)) continue;
    seen.add(key);
    cleaned.push(ch);
  }

  cleaned.sort((a, b) =>
    sortOrder === "asc"
      ? chapterNum(a) - chapterNum(b)
      : chapterNum(b) - chapterNum(a),
  );

  return cleaned.slice(offset, offset + limit).map((ch) => {
    const chSlug = String(ch.url ?? ch.slug ?? ch.number ?? "").trim();
    const num = ch.number ?? ch.chapter;
    const rawTitle = (ch.title || "").trim();
    const title =
      num != null && String(num).trim()
        ? rawTitle && !/^chap(?:ter)?\s*[\d.]+$/i.test(rawTitle)
          ? `Ch. ${String(num).trim()}: ${rawTitle}`
          : `Ch. ${String(num).trim()}`
        : rawTitle || `Ch. ${chSlug}`;

    const metaBits: string[] = [];
    if (ch.last_update) metaBits.push(ch.last_update);
    else if (ch.created_at) metaBits.push(String(ch.created_at).slice(0, 10));
    const metaLine = metaBits.length > 0 ? metaBits.join(" • ") : undefined;

    const ep: EpisodeLink & { meta?: string } = {
      title,
      link: encodeRef({
        k: "c",
        slug: ref.slug,
        ch: chSlug,
        t: title,
      }),
      description: metaLine,
      meta: metaLine,
    };
    return ep;
  });
};
