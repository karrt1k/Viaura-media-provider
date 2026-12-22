import { EpisodeLink, ProviderContext } from "../types";
import { getBaseUrl, normalizeUrl } from "./helpers";

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const { axios, cheerio, commonHeaders } = providerContext;
  const baseUrl = await getBaseUrl(providerContext);
  const seasonUrl = normalizeUrl(url, baseUrl);
  const sMatch = seasonUrl.match(/[?&]season=(\d+)/i);
  const seasonNum = sMatch ? parseInt(sMatch[1], 10) : 1;

  const res = await axios.get<string>(seasonUrl, {
    headers: { ...commonHeaders, Referer: `${baseUrl}/` },
  });
  const $ = cheerio.load(res.data);

  const scopedCards = $(`#cinejoy-season-${seasonNum} .cinejoy-ep-card`);
  const cards = scopedCards.length > 0 ? scopedCards : $(".cinejoy-ep-card");

  const seenEp = new Set<number>();
  const episodes: { num: number; item: EpisodeLink }[] = [];

  cards.each((_, el) => {
    const card = $(el);
    const thumbLink = card.find("a.cinejoy-ep-thumb-link[href]").first();
    const nameLink = card.find("a.cinejoy-ep-name[href]").first();
    const rawHref = thumbLink.attr("href") || nameLink.attr("href") || "";
    if (!rawHref) return;

    const epRouteM = rawHref.match(/\/season\/(\d+)\/episode\/(\d+)/i);
    if (epRouteM && parseInt(epRouteM[1], 10) !== seasonNum) return;

    const badgeTxt = card.find(".cinejoy-ep-badge-num").first().text().trim();
    const badgeM = badgeTxt.match(/E0*(\d+)/i);
    const epNum = epRouteM
      ? parseInt(epRouteM[2], 10)
      : badgeM
        ? parseInt(badgeM[1], 10)
        : 0;
    if (!epNum || seenEp.has(epNum)) return;
    seenEp.add(epNum);

    const epName = nameLink.text().replace(/\s+/g, " ").trim();
    const runtime = card.find(".cinejoy-ep-badge-time").first().text().trim();
    const desc = card.find(".cinejoy-ep-desc").first().text().replace(/\s+/g, " ").trim();
    const imgUrl = normalizeUrl(
      thumbLink.attr("data-episode-backdrop") ||
        card.find("img.cinejoy-ep-img").first().attr("src"),
      baseUrl,
    );

    const cleanName =
      epName && !/^Episode\s*\d+$/i.test(epName) ? `: ${epName}` : "";
    const durSuffix = runtime ? ` • ${runtime}` : "";

    episodes.push({
      num: epNum,
      item: {
        title: `Episode ${epNum}${cleanName}${durSuffix}`,
        link: normalizeUrl(rawHref, baseUrl),
        description: desc || undefined,
        image: imgUrl || undefined,
      },
    });
  });

  episodes.sort((a, b) => a.num - b.num);
  return episodes.map((e) => e.item);
};
