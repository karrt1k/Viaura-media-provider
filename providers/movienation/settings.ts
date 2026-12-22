import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "preferredQuality",
      type: "select",
      label: "Preferred Quality",
      description: "Prioritize this resolution when listing streams/downloads",
      options: [
        { label: "Auto (Highest Allowed)", value: "auto" },
        { label: "4K Ultra HD (2160p)", value: "2160" },
        { label: "1080p Full HD", value: "1080" },
        { label: "720p HD", value: "720" },
        { label: "480p SD", value: "480" },
      ],
      defaultValue: "auto",
    },
    {
      key: "allowedResolutions",
      type: "multiselect",
      label: "Allowed Resolutions",
      description: "Qualities to resolve and show (with exact file sizes)",
      options: [
        { label: "4K Ultra HD (2160p)", value: "2160" },
        { label: "1080p Full HD", value: "1080" },
        { label: "720p HD", value: "720" },
        { label: "480p SD", value: "480" },
      ],
      defaultValue: ["2160", "1080", "720", "480"],
    },
    {
      key: "preferredHost",
      type: "select",
      label: "Preferred Server / Host",
      description: "Prioritize R2 Direct, 10Gbps Google Photos, or GDFlix",
      options: [
        { label: "Auto (R2 Direct first)", value: "auto" },
        { label: "R2 Direct (Fast MP4)", value: "r2" },
        { label: "10Gbps (Google Photos)", value: "10gbps" },
        { label: "GDFlix (Instant DL)", value: "gdflix" },
      ],
      defaultValue: "auto",
    },
    {
      key: "mergeSeasons",
      type: "toggle",
      label: "Merge All Seasons Under One Series",
      description:
        "Automatically combine separate Season posts of the same series into one list",
      defaultValue: true,
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom Mirror Domain",
      description: "Override https://movienation.mom if domain changes",
      placeholder: "https://movienation.mom",
      defaultValue: "",
    },
  ];
};
