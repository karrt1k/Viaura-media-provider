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
        { label: "Auto (Highest Available)", value: "auto" },
        { label: "1080p Full HD", value: "1080" },
        { label: "720p HD", value: "720" },
        { label: "480p SD", value: "480" },
      ],
      defaultValue: "auto",
    },
    {
      key: "preferredAudio",
      type: "select",
      label: "Preferred Audio Language",
      description: "Prioritize streams containing your preferred audio track",
      options: [
        { label: "Auto (Multi-Audio first)", value: "auto" },
        { label: "Hindi", value: "Hindi" },
        { label: "English", value: "English" },
        { label: "Tamil", value: "Tamil" },
        { label: "Telugu", value: "Telugu" },
        { label: "Japanese", value: "Japanese" },
      ],
      defaultValue: "auto",
    },
    {
      key: "preferredHost",
      type: "select",
      label: "Preferred Server / Host",
      description: "Prioritize a specific MultiMovies streaming host",
      options: [
        { label: "Auto (Best Multi-Audio first)", value: "auto" },
        { label: "EarnVids (Multi-Audio)", value: "earnvids" },
        { label: "Vidara (Subtitles + HLS)", value: "vidara" },
        { label: "Orion (Multi-Audio HLS)", value: "orion" },
        { label: "InsertUnit (HLS)", value: "insertunit" },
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
      key: "baseUrlOverride",
      type: "text",
      label: "Custom Mirror Domain",
      description: "Override https://m1.multimovies.bar if the domain changes",
      placeholder: "https://m1.multimovies.bar",
      defaultValue: "",
    },
  ];
};
