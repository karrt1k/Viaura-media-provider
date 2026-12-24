import { EpisodeLink, ProviderContext } from "../types";
import {
  cleanSynopsis,
  decodeRef,
  encodeRef,
  getApiBase,
  queryAniListGraphQL,
  siteHeaders,
} from "./helpers";

interface AnimetsuEpRaw {
  ep_num?: number;
  number?: number;
  name?: string;
  title?: string;
  img?: string;
  image?: string;
  desc?: string;
  description?: string;
  duration?: number;
  runtime?: number;
  sub?: boolean;
  dub?: boolean;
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

  const apiBase = await getApiBase(providerContext);
  try {
    const res = await providerContext.axios.get<AnimetsuEpRaw[]>(
      `${apiBase}/eps/${ref.id}`,
      {
        headers: siteHeaders(providerContext),
        timeout: 8000,
      },
    );
    const list =
      typeof res.data === "string"
        ? (JSON.parse(res.data) as AnimetsuEpRaw[])
        : res.data;

    if (Array.isArray(list) && list.length > 0) {
      return list
        .slice()
        .sort((a, b) => (a.ep_num || a.number || 0) - (b.ep_num || b.number || 0))
        .map((ep, idx) => {
          const num = ep.ep_num || ep.number || idx + 1;
          const rawName = (ep.title || ep.name || "").trim();
          const hasCustomName =
            Boolean(rawName) && !new RegExp(`^Episode\\s*${num}$`, "i").test(rawName);
          const audioTags: string[] = [];
          if (ep.sub !== false) audioTags.push("Sub");
          if (ep.dub === true) audioTags.push("Dub");
          const audioBadge =
            audioTags.length > 0 ? ` • ${audioTags.join("/")}` : "";
          const title = hasCustomName
            ? `Episode ${num}: ${rawName}${audioBadge}`
            : `Episode ${num}${audioBadge}`;

          const durMin = ep.duration || ep.runtime || 0;
          const durSec = durMin > 0 ? durMin * 60 : ref.dur || 1440;
          const img = (ep.image || ep.img || "").trim();
          return {
            title,
            link: encodeRef({
              id: ref.id,
              malId: ref.malId,
              title: ref.title,
              ep: num,
              dur: durSec,
              hasSub: ep.sub !== false,
              hasDub: ep.dub === true,
            }),
            description: cleanSynopsis(ep.description || ep.desc) || undefined,
            image: img && /^https?:\/\//i.test(img) ? img : undefined,
          };
        });
    }
  } catch {
    // Fall back to AniList episode count
  }

  const gql = await queryAniListGraphQL<{
    Media?: { episodes?: number | null; duration?: number | null };
  }>(
    `query($id:Int){Media(id:$id,type:ANIME){episodes duration}}`,
    { id: ref.id },
    providerContext,
  );
  const count = gql?.Media?.episodes || 1;
  const durSec = gql?.Media?.duration ? gql.Media.duration * 60 : ref.dur || 1440;
  const out: EpisodeLink[] = [];
  for (let n = 1; n <= count; n++) {
    out.push({
      title: `Episode ${n}`,
      link: encodeRef({
        id: ref.id,
        malId: ref.malId,
        title: ref.title,
        ep: n,
        dur: durSec,
      }),
    });
  }
  return out;
};
