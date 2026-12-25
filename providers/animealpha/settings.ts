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
      description: "Prioritize this AV1 MKV resolution when listing streams & downloads",
      options: [
        { label: "Auto (Highest Available)", value: "auto" },
        { label: "1080p Full HD (1920x1080)", value: "1080" },
        { label: "720p HD (1280x720)", value: "720" },
        { label: "480p SD (854x480)", value: "480" },
        { label: "360p Data Saver (640x360)", value: "360" },
      ],
      defaultValue: "auto",
    },
    {
      key: "enableAniSkip",
      type: "toggle",
      label: "Load AniSkip Intro/Outro Chapters",
      description: "Look up MAL ID via AniList to attach Intro/Outro skip buttons",
      defaultValue: true,
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom AnimeAlpha Domain",
      description: "Optional custom mirror URL (default: https://animealpha.cc)",
      placeholder: "https://animealpha.cc",
      defaultValue: "",
    },
  ];
};
