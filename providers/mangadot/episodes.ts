import { EpisodeLink, ProviderContext } from "../types";
import {
  MdChapterRow,
  buildQuery,
  decodeRef,
  encodeRef,
  getPreferredLanguage,
  getSetting,
  mdotGetJson,
} from "./helpers";

function numericChapter(val: number | string | null | undefined): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : -1;
}

function dedupeChapters(rows: MdChapterRow[]): MdChapterRow[] {
  const best = new Map<string, MdChapterRow>();
  const keys: string[] = [];
  for (const ch of rows) {
    const lang = (ch.language || "").toLowerCase();
    const vol = ch.volume_number != null ? String(ch.volume_number).trim() : "";
    const num =
      ch.chapter_number != null ? String(ch.chapter_number).trim() : "";
    const key = num ? `${lang}:${vol}:${num}` : `id:${ch.id}`;
    const prev = best.get(key);
    if (!prev) {
      best.set(key, ch);
      keys.push(key);
      continue;
    }
    const curPages = Number(ch.page_count || 0);
    const prevPages = Number(prev.page_count || 0);
    const curDate = ch.date_added || "";
    const prevDate = prev.date_added || "";
    if (curPages > prevPages || (curPages === prevPages && curDate > prevDate)) {
      best.set(key, ch);
    }
  }
  return keys.map((k) => best.get(k)!);
}

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeRef(url);
  if (!ref || !Number.isFinite(ref.id)) return [];

  const lang = (
    ref.lang || (await getPreferredLanguage(providerContext))
  ).toLowerCase();
  const order =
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

  const qs =
    lang && lang !== "all" ? `?${buildQuery([["lang", lang]])}` : "";
  const data = await mdotGetJson<MdChapterRow[]>(
    `/api/manga/${ref.id}/chapters/list${qs}`,
    providerContext,
  );

  if (!Array.isArray(data) || data.length === 0) return [];

  const filtered =
    lang && lang !== "all"
      ? data.filter((c) => (c.language || "").toLowerCase() === lang)
      : data;

  const list = dedupe ? dedupeChapters(filtered) : filtered;
  list.sort((a, b) => {
    const na = numericChapter(a.chapter_number);
    const nb = numericChapter(b.chapter_number);
    if (na !== nb) return order === "asc" ? na - nb : nb - na;
    const da = a.date_added || "";
    const db = b.date_added || "";
    return order === "asc" ? da.localeCompare(db) : db.localeCompare(da);
  });

  const includeLang = lang === "all";
  return list.slice(0, 1500).map((ch) => {
    const parts: string[] = [];
    if (ch.volume_number != null && String(ch.volume_number).trim()) {
      parts.push(`Vol. ${String(ch.volume_number).trim()}`);
    }
    if (ch.chapter_number != null && String(ch.chapter_number).trim()) {
      parts.push(`Ch. ${String(ch.chapter_number).trim()}`);
    } else if (parts.length === 0) {
      parts.push("Oneshot");
    }
    let title = parts.join(" ");
    const chTitle = (ch.chapter_title || "").trim();
    if (chTitle && chTitle.toLowerCase() !== `chapter ${ch.chapter_number}`) {
      title += `: ${chTitle}`;
    }
    if (includeLang && ch.language) {
      title += ` [${ch.language.toUpperCase()}]`;
    }

    const metaBits: string[] = [];
    if (ch.page_count && ch.page_count > 0) metaBits.push(`${ch.page_count}p`);
    if (ch.date_added) metaBits.push(ch.date_added.slice(0, 10));
    const group = (ch.group_name || ch.scanlator_name || "").trim();
    if (group) metaBits.push(group);
    const metaLine = metaBits.length > 0 ? metaBits.join(" • ") : undefined;

    const ep: EpisodeLink & { meta?: string } = {
      title,
      link: encodeRef({
        k: "c",
        id: Number(ch.id),
        s: ch.source || "user",
        t: title,
      }),
      description: metaLine,
      meta: metaLine,
    };
    return ep;
  });
};
