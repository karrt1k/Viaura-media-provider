import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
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
      description: "Automatically load VTT/SRT subtitle tracks when available",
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
      label: "Custom Mirror Domain",
      description:
        "Override domain (mirrors: anipm.pk, ani.vg, ani.pm, ani.nz, anipm.net)",
      placeholder: "https://anipm.pk",
      defaultValue: "",
    },
  ];
};
