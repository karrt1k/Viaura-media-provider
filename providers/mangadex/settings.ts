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
      label: "Preferred Chapter Language",
      description:
        "Show this language first in chapter pickers (all available languages remain selectable)",
      options: [
        { label: "English (EN)", value: "en" },
        { label: "Hindi (HI)", value: "hi" },
        { label: "Japanese (JA)", value: "ja" },
        { label: "Korean (KO)", value: "ko" },
        { label: "Chinese (ZH)", value: "zh" },
        { label: "Spanish (ES)", value: "es" },
        { label: "Portuguese BR (PT-BR)", value: "pt-br" },
        { label: "French (FR)", value: "fr" },
        { label: "Indonesian (ID)", value: "id" },
        { label: "All Languages", value: "all" },
      ],
      defaultValue: "en",
    },
    {
      key: "mergeEditions",
      type: "toggle",
      label: "Merge Colored & Black/White Editions",
      description:
        "Combine Colored and Black & White versions of the same title under one page",
      defaultValue: true,
    },
    {
      key: "preferredEdition",
      type: "select",
      label: "Default Edition",
      description: "Choose which edition opens first when multiple exist",
      options: [
        { label: "Auto (Black & White first)", value: "auto" },
        { label: "Colored First", value: "colored" },
        { label: "Black & White First", value: "bw" },
      ],
      defaultValue: "auto",
    },
    {
      key: "imageQuality",
      type: "select",
      label: "Page Image Quality",
      description:
        "Data Saver uses ~10x less mobile data with crisp quality; Original loads full raw PNG/JPG",
      options: [
        { label: "Data Saver (Recommended • Low Data)", value: "data-saver" },
        { label: "Original (Full Raw • High Data)", value: "data" },
      ],
      defaultValue: "data-saver",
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
