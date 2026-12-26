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
      description: "Qualities to resolve and display with exact file sizes",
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
      description: "Prioritize R2 Cloud, Fast Workers, or PixelDrain",
      options: [
        { label: "Auto (R2 Cloud first)", value: "auto" },
        { label: "R2 Cloud (Direct MKV)", value: "r2" },
        { label: "Workers Direct (/zfile & /wfile)", value: "workers" },
        { label: "PixelDrain / Instant", value: "pixeldrain" },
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
      label: "Custom MoviesMod Mirror",
      description: "Override https://moviesmod.ceo if the domain changes",
      placeholder: "https://moviesmod.ceo",
      defaultValue: "",
    },
  ];
};
