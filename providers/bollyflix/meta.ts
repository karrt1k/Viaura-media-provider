import { Info, Link, ProviderContext } from "../types";
import {
  BollyQualityRef,
  cleanPostTitle,
  encodeBundle,
  extractAudioHint,
  fetchHtml,
  getBaseUrl,
  isBollyDownloadHost,
  normalizeUrl,
  parseQualityAndSize,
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
    $("h1.title, h1.single-title, h1.entry-title").first().text().trim() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").first().text().trim() ||
    "Untitled";
  const title = cleanPostTitle(rawTitle);

  const rawPoster =
    $(".thecontent img, .entry-content img").first().attr("src") ||
    $('meta[property="og:image"]').attr("content") ||
    "";
  const image = normalizeUrl(rawPoster, baseUrl);

  const synopsis = (
    $("h2:contains('Storyline'), h3:contains('Storyline')")
      .first()
      .next("p")
      .text() ||
    $('meta[name="description"]').attr("content") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();

  const imdbId =
    html.match(/imdb\.com\/title\/(tt\d{6,10})/i)?.[1] || "";

  const ratingMatch =
    html.match(/IMDb\s*Rating\s*:?\s*(\d(?:\.\d)?)\s*\/\s*10/i)?.[1] || "";

  const tags: string[] = [];
  const audioAll = extractAudioHint(rawTitle);
  if (audioAll) tags.push(audioAll);
  $(".thecategory a, .tags a").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t && !tags.includes(t) && tags.length < 10) tags.push(t);
  });

  // Group <h3/h4/h5> labels with adjacent <a class="dl"> download links
  const content = $(".thecontent, .entry-content, article").first();
  const bundles: BollyQualityRef[] = [];
  const seenLink = new Set<string>();

  content.find("a[href]").each((_, el) => {
    const a = $(el);
    const href = (a.attr("href") || "").trim();
    if (!isBollyDownloadHost(href) || seenLink.has(href)) return;
    seenLink.add(href);

    // Look backward for closest heading label
    let headingText = "";
    const parent = a.parent();
    const prevH = parent.prevAll("h2, h3, h4, h5, p").first();
    if (prevH.length) headingText = prevH.text();
    if (!/\d{3,4}p|4k/i.test(headingText)) {
      const altH = a.prevAll("h2, h3, h4, h5, strong").first();
      if (altH.length) headingText = altH.text();
    }
    const labelSource = `${headingText} ${a.text()}`.replace(/\s+/g, " ").trim();
    const { quality, qualityLabel, size } = parseQualityAndSize(labelSource);
    const audioHint = extractAudioHint(labelSource) || audioAll;

    // Group matching quality+size bundles together (e.g. linksmod + fastdlserver)
    const existing = bundles.find(
      (b) => b.qualityLabel === qualityLabel && b.size === size,
    );
    if (existing) {
      if (!existing.links.includes(href)) existing.links.push(href);
    } else {
      bundles.push({
        quality,
        qualityLabel,
        size,
        audioHint,
        links: [href],
      });
    }
  });

  const isSeries =
    /season\s*\d+|s\d{1,2}\s*(?:complete|ep|e\d)|web\s*series|episode/i.test(
      rawTitle + " " + pageUrl,
    );

  const linkList: Link[] = [];
  for (const b of bundles) {
    const label = `${b.qualityLabel}${b.size ? ` [${b.size}]` : ""}${b.audioHint ? ` • ${b.audioHint}` : ""}`;
    linkList.push({
      title: label,
      quality: b.quality,
      directLinks: [
        {
          title: label,
          link: encodeBundle(b),
          type: isSeries ? "series" : "movie",
        },
      ],
    });
  }

  return {
    title,
    image,
    poster: image,
    synopsis: synopsis || "No synopsis available.",
    isAnime: /\/anime\//i.test(html) || /\banime\b/i.test(tags.join(" ")),
    imdbId,
    type: isSeries ? "series" : "movie",
    tags: tags.length > 0 ? tags : undefined,
    rating: ratingMatch || undefined,
    webUrl: pageUrl,
    linkList,
  };
};
