import { Info, Link, ProviderContext } from "../types";
import {
  cleanTitle,
  encodeSeasonRef,
  fetchHtml,
  getBaseUrl,
  normalizeUrl,
} from "./helpers";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  provider: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const baseUrl = await getBaseUrl(providerContext);
  const pageUrl = normalizeUrl(link, baseUrl);
  const html = await fetchHtml(pageUrl, providerContext, `${baseUrl}/`);
  const { cheerio } = providerContext;
  const $ = cheerio.load(html);

  const rawTitle =
    $("h1.entry-title").first().text().trim() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text().trim() ||
    "Untitled";
  const title = cleanTitle(rawTitle);

  const rawPoster =
    $(".post-thumbnail img").first().attr("data-src") ||
    $(".post-thumbnail img").first().attr("src") ||
    $('meta[property="og:image"]').attr("content") ||
    "";
  const image = normalizeUrl(rawPoster, baseUrl);

  const synopsis = (
    $(".description p").first().text() ||
    $(".overview p").first().text() ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const tags: string[] = [];
  $(".genres a, .category a, .tags a").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t && !tags.includes(t) && tags.length < 12) {
      tags.push(t);
    }
  });

  const ratingMatch =
    $(".vote, .rating").first().text().match(/(\d+(?:\.\d+)?)/)?.[1] || "";

  const isMovie = /\/movies\//i.test(pageUrl);
  const linkList: Link[] = [];

  if (isMovie) {
    linkList.push({
      title: "Watch Movie",
      directLinks: [
        {
          title: title,
          link: pageUrl,
          type: "movie",
        },
      ],
    });
  } else {
    // Collect seasons via data-season / data-post buttons (ToroFilm)
    const seasons: { num: string; label: string; postId: string }[] = [];
    const seenSeason = new Set<string>();

    $("[data-season][data-post]").each((_, el) => {
      const btn = $(el);
      const sNum = (btn.attr("data-season") || "").trim();
      const postId = (btn.attr("data-post") || "").trim();
      if (!sNum || !postId || seenSeason.has(sNum)) return;
      seenSeason.add(sNum);
      const label = btn.text().replace(/\s+/g, " ").trim() || `Season ${sNum}`;
      seasons.push({ num: sNum, label, postId });
    });

    if (seasons.length > 0) {
      for (const s of seasons) {
        linkList.push({
          title: /^season/i.test(s.label) ? s.label : `Season ${s.num}`,
          episodesLink: encodeSeasonRef({
            baseUrl,
            postId: s.postId,
            season: s.num,
            seriesUrl: pageUrl,
          }),
        });
      }
    } else {
      // Inline episodes fallback
      const directLinks: NonNullable<Link["directLinks"]> = [];
      const seenEp = new Set<string>();
      $("a[href*='/episode/']").each((_, el) => {
        const a = $(el);
        const epUrl = normalizeUrl(a.attr("href"), baseUrl);
        if (!epUrl || seenEp.has(epUrl)) return;
        seenEp.add(epUrl);
        const epTitle =
          a.find(".entry-title").text().replace(/\s+/g, " ").trim() ||
          a.text().replace(/\s+/g, " ").trim() ||
          `Episode ${directLinks.length + 1}`;
        directLinks.push({
          title: epTitle,
          link: epUrl,
          type: "series",
        });
      });
      if (directLinks.length > 0) {
        linkList.push({
          title: "Episodes",
          directLinks,
        });
      } else {
        linkList.push({
          title: "Watch",
          directLinks: [{ title, link: pageUrl, type: "movie" }],
        });
      }
    }
  }

  return {
    title,
    image,
    poster: image,
    synopsis: synopsis || "No synopsis available.",
    isAnime: true,
    imdbId: "",
    type: isMovie ? "movie" : "series",
    tags: tags.length > 0 ? tags : undefined,
    rating: ratingMatch || undefined,
    webUrl: pageUrl,
    linkList,
  };
};
