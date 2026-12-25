import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "preferredDomain",
      type: "select",
      label: "Re:ANIME Mirror Domain",
      description: "Choose primary Re:ANIME domain (auto-fallbacks across all mirrors)",
      options: [
        { label: "Auto (Best Working Mirror)", value: "auto" },
        { label: "reanime.cz (Primary)", value: "https://reanime.cz" },
        { label: "reanime.wtf (Mirror)", value: "https://reanime.wtf" },
        { label: "reanime.bz (Mirror)", value: "https://reanime.bz" },
        { label: "reanime.to (Mirror)", value: "https://reanime.to" },
      ],
      defaultValue: "auto",
    },
    {
      key: "preferredAudio",
      type: "select",
      label: "Preferred Audio Track",
      description: "Prioritize Japanese (Sub) or English (Dub) audio streams",
      options: [
        { label: "Auto (Sub & Dub)", value: "auto" },
        { label: "Japanese (Sub)", value: "sub" },
        { label: "English (Dub)", value: "dub" },
      ],
      defaultValue: "auto",
    },
    {
      key: "preferredQuality",
      type: "select",
      label: "Preferred Quality",
      description: "Prioritize this resolution when listing streams",
      options: [
        { label: "Auto (Highest Available)", value: "auto" },
        { label: "1080p Full HD", value: "1080" },
        { label: "720p HD", value: "720" },
        { label: "480p SD", value: "480" },
      ],
      defaultValue: "auto",
    },
    {
      key: "autoSubtitles",
      type: "toggle",
      label: "Attach External Subtitles",
      description: "Automatically load ASS/VTT/SRT subtitle tracks when available",
      defaultValue: true,
    },
    {
      key: "mergeSeasons",
      type: "toggle",
      label: "Merge Sequel Seasons",
      description: "Include linked prequel/sequel TV seasons in one series page",
      defaultValue: true,
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom Re:ANIME Mirror URL",
      description: "Optional custom Re:ANIME domain override (e.g. https://reanime.wtf)",
      placeholder: "https://reanime.cz",
      defaultValue: "",
    },
  ];
};
