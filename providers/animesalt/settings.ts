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
      description: "Prioritize this resolution when available",
      options: [
        { label: "Auto (Multi-Audio HLS Master)", value: "auto" },
        { label: "1080p Full HD", value: "1080" },
        { label: "720p HD", value: "720" },
        { label: "480p SD", value: "480" },
      ],
      defaultValue: "auto",
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom AnimeSalt Mirror",
      description: "Override https://animesalt.pw if the domain changes",
      placeholder: "https://animesalt.pw",
      defaultValue: "",
    },
  ];
};
