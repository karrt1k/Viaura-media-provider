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
      description: "Prioritize XCloud R2 20Gbps, R2 Cloud, GoFile, or GDFlix",
      options: [
        { label: "Auto (XCloud R2 first)", value: "auto" },
        { label: "XCloud R2 (20Gbps / Cloud)", value: "r2" },
        { label: "GoFile Direct", value: "gofile" },
        { label: "GDFlix / PixelDrain", value: "gdflix" },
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
      label: "Custom VegaMovies Domain",
      description: "Override https://new3.vegamovies9.sbs if domain changes",
      placeholder: "https://new3.vegamovies9.sbs",
      defaultValue: "",
    },
  ];
};
