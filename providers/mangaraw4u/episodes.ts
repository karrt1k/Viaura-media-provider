import { EpisodeLink, ProviderContext } from "../types";
import {
  decodeRef,
  encodeRef,
  formatChapterNumber,
  getBaseUrl,
  getSetting,
  mr4uGetHtml,
} from "./helpers";

interface ParsedChapter {
  slug: string;
  chSlug: string;
  num: number;
  numLabel: string;
  views: string;
  updated: string;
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

  const baseUrl = await getBaseUrl(providerContext);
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

  const html = await mr4uGetHtml(`${baseUrl}/manga/${ref.slug}`, providerContext);
  const $ = providerContext.cheerio.load(html);

  const parsed: ParsedChapter[] = [];
  const seenCh = new Set<string>();

  $(".detail-chapter-row").each((_, el) => {
    const row = $(el);
    const href = row.find("a[href*='/manga/']").first().attr("href") || "";
    const parts = href.split("/").filter(Boolean);
    const chSlug = parts[parts.length - 1] || "";
    if (!chSlug) return;

    const rawNum = row.attr("data-chapter-number") || "";
    const numLabel =
      formatChapterNumber(rawNum) ||
      row.find("a").first().text().replace(/^Ch\.?\s*/i, "").trim();
    const key = numLabel || chSlug;
    if (dedupe && seenCh.has(key)) return;
    seenCh.add(key);

    const views = row.find(".detail-col-views").text().replace(/\s+/g, " ").trim();
    const updated = row.find(".detail-col-updated").text().replace(/\s+/g, " ").trim();
    const numVal = Number(rawNum);

    parsed.push({
      slug: ref.slug,
      chSlug,
      num: Number.isFinite(numVal) ? numVal : -1,
      numLabel: numLabel || chSlug,
      views,
      updated,
    });
  });

  parsed.sort((a, b) =>
    sortOrder === "asc" ? a.num - b.num : b.num - a.num,
  );

  return parsed.slice(offset, offset + limit).map((ch) => {
    const title = `Ch. ${ch.numLabel}`;
    const metaBits: string[] = [];
    if (ch.updated) metaBits.push(ch.updated);
    if (ch.views && ch.views !== "0") metaBits.push(`${ch.views} views`);
    const metaLine = metaBits.length > 0 ? metaBits.join(" • ") : undefined;

    const ep: EpisodeLink & { meta?: string } = {
      title,
      link: encodeRef({
        k: "c",
        slug: ch.slug,
        ch: ch.chSlug,
        t: title,
      }),
      description: metaLine,
      meta: metaLine,
    };
    return ep;
  });
};
