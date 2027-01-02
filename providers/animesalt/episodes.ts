import { EpisodeLink, ProviderContext } from "../types";
import {
  cleanTitle,
  decodeSeasonRef,
  fetchHtml,
  getBaseUrl,
  normalizeUrl,
} from "./helpers";

export const getEpisodeLinks = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const ref = decodeSeasonRef(url);
  const baseUrl = ref?.baseUrl || (await getBaseUrl(providerContext));

  let html = "";
  let referer = `${baseUrl}/`;
  if (ref) {
    referer = ref.seriesUrl;
    const ajaxUrl = `${baseUrl}/wp-admin/admin-ajax.php?action=action_select_season&season=${encodeURIComponent(ref.season)}&post=${encodeURIComponent(ref.postId)}`;
    html = await fetchHtml(ajaxUrl, providerContext, referer, true);
  } else {
    html = await fetchHtml(normalizeUrl(url, baseUrl), providerContext, referer);
  }

  const { cheerio } = providerContext;
  const $ = cheerio.load(html);
  const episodes: EpisodeLink[] = [];
  const seen = new Set<string>();

  $("article, li").each((_, el) => {
    const node = $(el);
    const a = node.find("a[href*='/episode/']").first();
    const epUrl = normalizeUrl(a.attr("href"), baseUrl);
    if (!epUrl || seen.has(epUrl)) return;
    seen.add(epUrl);

    const numTxt = node.find(".num-epi").first().text().replace(/\s+/g, " ").trim();
    const rawTitle =
      node.find(".entry-title").first().text().replace(/\s+/g, " ").trim() ||
      a.attr("title") ||
      a.text().replace(/\s+/g, " ").trim() ||
      `Episode ${episodes.length + 1}`;
    const title = numTxt && !rawTitle.includes(numTxt)
      ? `${numTxt} • ${cleanTitle(rawTitle)}`
      : cleanTitle(rawTitle);

    const img = node.find("img").first();
    const image = normalizeUrl(
      img.attr("data-src") || img.attr("src"),
      baseUrl,
    );

    episodes.push({
      title,
      link: epUrl,
      image: image || undefined,
    });
  });

  if (episodes.length === 0) {
    $("a[href*='/episode/']").each((_, el) => {
      const a = $(el);
      const epUrl = normalizeUrl(a.attr("href"), baseUrl);
      if (!epUrl || seen.has(epUrl)) return;
      seen.add(epUrl);
      const title =
        a.text().replace(/\s+/g, " ").trim() || `Episode ${episodes.length + 1}`;
      episodes.push({ title, link: epUrl });
    });
  }

  return episodes;
};
