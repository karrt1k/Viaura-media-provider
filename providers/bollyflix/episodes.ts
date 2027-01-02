import { EpisodeLink, ProviderContext } from "../types";
import { decodeBundle, FALLBACK_UA } from "./helpers";

export const getEpisodeLinks = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const bundle = decodeBundle(url);
  if (!bundle) return [];

  const { axios, cheerio, commonHeaders } = providerContext;
  const ua = commonHeaders["User-Agent"] || FALLBACK_UA;
  const out: EpisodeLink[] = [];
  const seen = new Set<string>();

  for (const target of bundle.links) {
    try {
      const res = await axios.get<string>(target, {
        headers: { "User-Agent": ua },
        timeout: 15000,
        responseType: "text",
      });
      const $ = cheerio.load(String(res.data || ""));
      $("a[href]").each((_, el) => {
        const a = $(el);
        const href = (a.attr("href") || "").trim();
        const txt = a.text().replace(/\s+/g, " ").trim();
        if (!/^https?:\/\//i.test(href) || seen.has(href)) return;
        if (/(?:gofile\.io\/d\/|gdflix\.|hubcloud\.|driveseed\.|fastdlserver\.)/i.test(href)) {
          seen.add(href);
          out.push({
            title: txt || `Episode ${out.length + 1}`,
            link: href,
          });
        }
      });
    } catch {
      // Skip failing mirror
    }
  }
  return out;
};
