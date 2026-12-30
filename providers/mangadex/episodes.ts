import { EpisodeLink, ProviderContext } from "../types";
import {
  MdChapter,
  MdCollectionResponse,
  buildQuery,
  decodeRef,
  encodeRef,
  getPreferredLanguage,
  getSetting,
  mdGetJson,
} from "./helpers";

function getScanlationGroup(ch: MdChapter): string {
  const rel = ch.relationships?.find((r) => r.type === "scanlation_group");
  return typeof rel?.attributes?.name === "string"
    ? rel.attributes.name.trim()
    : "";
}

function buildChapterLabel(ch: MdChapter, includeLang: boolean): string {
  const attrs = ch.attributes || {};
  const parts: string[] = [];

  if (attrs.volume && attrs.volume.trim()) {
    parts.push(`Vol. ${attrs.volume.trim()}`);
  }
  if (attrs.chapter && attrs.chapter.trim()) {
    parts.push(`Ch. ${attrs.chapter.trim()}`);
  } else if (parts.length === 0) {
    parts.push("Oneshot");
  }

  let label = parts.join(" ");
  const chTitle = attrs.title?.trim();
  if (chTitle) {
    label += `: ${chTitle}`;
  }

  if (includeLang && attrs.translatedLanguage) {
    label += ` [${attrs.translatedLanguage.toUpperCase()}]`;
  }
  return label;
}

function dedupeByChapterNumber(chapters: MdChapter[]): MdChapter[] {
  const best = new Map<string, MdChapter>();
  const orderedKeys: string[] = [];

  for (const ch of chapters) {
    const attrs = ch.attributes || {};
    const num = attrs.chapter?.trim();
    const lang = (attrs.translatedLanguage || "").toLowerCase();
    const key = num
      ? `${lang}:${attrs.volume?.trim() || ""}:${num}`
      : `id:${ch.id}`;

    const existing = best.get(key);
    if (!existing) {
      best.set(key, ch);
      orderedKeys.push(key);
      continue;
    }

    const curPages = Number(attrs.pages || 0);
    const prevPages = Number(existing.attributes?.pages || 0);
    const curTime = attrs.publishAt || "";
    const prevTime = existing.attributes?.publishAt || "";
    if (curPages > prevPages || (curPages === prevPages && curTime > prevTime)) {
      best.set(key, ch);
    }
  }

  return orderedKeys.map((k) => best.get(k)!);
}

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef(url);
  if (!ref || !ref.id) return [];

  const lang =
    ref.k === "l" ? ref.lang : await getPreferredLanguage(providerContext);
  const offset = ref.k === "l" ? Math.max(0, ref.offset || 0) : 0;
  const limit =
    ref.k === "l" ? Math.min(500, Math.max(1, ref.limit || 500)) : 500;
  const order =
    ref.k === "l"
      ? ref.order
      : (await getSetting<string>(providerContext, "chapterSort", "desc")) ===
          "asc"
        ? "asc"
        : "desc";
  const dedupe = await getSetting<boolean>(
    providerContext,
    "dedupeChapters",
    true,
  );

  const pairs: Array<[string, string | number]> = [
    ["limit", limit],
    ["offset", offset],
    ["includeExternalUrl", 0],
    ["includeEmptyPages", 0],
    ["order[chapter]", order],
    ["order[volume]", order],
    ["includes[]", "scanlation_group"],
  ];
  if (lang !== "all") {
    pairs.push(["translatedLanguage[]", lang]);
  }

  const data = await mdGetJson<MdCollectionResponse<MdChapter>>(
    `/manga/${ref.id}/feed?${buildQuery(pairs)}`,
    providerContext,
  );

  const raw = Array.isArray(data?.data) ? data.data : [];
  const readable = raw.filter(
    (ch) =>
      ch &&
      ch.id &&
      !ch.attributes?.externalUrl &&
      Number(ch.attributes?.pages || 0) > 0,
  );

  const finalChapters = dedupe ? dedupeByChapterNumber(readable) : readable;
  const includeLang = lang === "all";

  return finalChapters.map((ch) => {
    const title = buildChapterLabel(ch, includeLang);
    const group = getScanlationGroup(ch);
    const metaBits: string[] = [];
    if (ch.attributes?.pages) {
      metaBits.push(`${ch.attributes.pages}p`);
    }
    if (ch.attributes?.publishAt) {
      metaBits.push(ch.attributes.publishAt.slice(0, 10));
    }
    if (group) {
      metaBits.push(group);
    }
    const metaLine = metaBits.length > 0 ? metaBits.join(" • ") : undefined;

    const ep: EpisodeLink & { meta?: string } = {
      title,
      link: encodeRef({
        k: "c",
        id: ch.id,
        t: title,
        p: ch.attributes?.pages,
      }),
      description: metaLine,
      meta: metaLine,
    };
    return ep;
  });
};
