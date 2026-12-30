import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "preferredLanguage",
      type: "select",
      label: "Chapter Language",
      description:
        "Preferred translation language for catalogs and chapter lists (falls back to any available language if empty)",
      options: [
        { label: "English (EN)", value: "en" },
        { label: "Hindi (HI)", value: "hi" },
        { label: "Japanese (JA)", value: "ja" },
        { label: "Spanish (ES)", value: "es" },
        { label: "Portuguese BR (PT-BR)", value: "pt-br" },
        { label: "French (FR)", value: "fr" },
        { label: "Indonesian (ID)", value: "id" },
        { label: "All Languages", value: "all" },
      ],
      defaultValue: "en",
    },
    {
      key: "imageQuality",
      type: "select",
      label: "Page Image Quality",
      description:
        "Original gives crisp full-resolution pages; Data Saver loads faster and uses less data",
      options: [
        { label: "Original (High Resolution)", value: "data" },
        { label: "Data Saver (Faster / Smaller)", value: "data-saver" },
      ],
      defaultValue: "data",
    },
    {
      key: "contentFilter",
      type: "select",
      label: "Content Rating Filter",
      description: "Choose which content ratings appear in browse and search",
      options: [
        { label: "Safe & Suggestive", value: "safe_suggestive" },
        { label: "Safe Only", value: "safe" },
        { label: "Include Erotica", value: "all" },
      ],
      defaultValue: "safe_suggestive",
    },
    {
      key: "chapterSort",
      type: "select",
      label: "Chapter Order",
      description: "Sort chapters newest-first or starting from Chapter 1",
      options: [
        { label: "Latest Chapter First", value: "desc" },
        { label: "Chapter 1 First", value: "asc" },
      ],
      defaultValue: "desc",
    },
    {
      key: "dedupeChapters",
      type: "toggle",
      label: "Hide Duplicate Chapters",
      description:
        "Keep the best upload per chapter number when multiple scanlation groups upload the same chapter",
      defaultValue: true,
    },
    {
      key: "apiBaseOverride",
      type: "text",
      label: "Custom API Endpoint",
      description: "Leave empty to use official https://api.mangadex.org",
      placeholder: "https://api.mangadex.org",
      defaultValue: "",
    },
  ];
};
