import { Info, Link, ProviderContext } from "../types";
import {
  cleanHref,
  cleanTitle,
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
    $("h2.entry-title").first().text().trim() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text().trim() ||
    "Untitled";
  const title = cleanTitle(rawTitle);

  const rawPoster =
    $(".entry-content img").first().attr("src") ||
    $('meta[property="og:image"]').attr("content") ||
    "";
  const image = normalizeUrl(rawPoster, baseUrl);

  const synopsis = (
    $(".entry-content p")
      .toArray()
      .map((el) => $(el).text().replace(/\s+/g, " ").trim())
      .find((t) => t.length > 60 && !/watch online|free download|directed by/i.test(t)) ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const tags: string[] = [];
  for (const lang of ["Telugu", "Tamil", "Hindi", "Malayalam", "Kannada", "English", "Bollywood", "Hollywood"]) {
    if (new RegExp(`\\b${lang}\\b`, "i").test(rawTitle + " " + pageUrl)) {
      tags.push(lang);
    }
  }

  // Collect direct stream server URLs (vcdnlare / etc.) right from post
  const streamLinks: string[] = [];
  $("a[href], iframe[src]").each((_, el) => {
    const raw = $(el).attr("href") || $(el).attr("src") || "";
    const href = cleanHref(raw);
    if (!href) return;
    if (/vcdnlare\.|vcdnx\.|hglink\.|streamwish\.|vidhide\./i.test(href)) {
      if (!streamLinks.includes(href)) streamLinks.push(href);
    }
  });

  const linkList: Link[] = [
    {
      title: streamLinks.length > 0 ? "Watch Online (HLS)" : "Watch Movie",
      directLinks: [
        {
          title,
          link: pageUrl,
          type: "movie",
        },
      ],
    },
  ];

  return {
    title,
    image,
    poster: image,
    synopsis: synopsis || "No synopsis available.",
    imdbId: "",
    type: "movie",
    tags: tags.length > 0 ? tags : undefined,
    webUrl: pageUrl,
    linkList,
  };
};
