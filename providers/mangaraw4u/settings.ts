import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "enableEnglishResolver",
      type: "toggle",
      label: "Search Original Japanese from English",
      description:
        "Automatically translate English or Romaji queries (e.g. Demon Slayer, Solo Leveling) to find original Japanese raw manga",
      defaultValue: true,
    },
    {
      key: "mergeEditions",
      type: "toggle",
      label: "Merge Colored & Black/White Editions",
      description:
        "Keep Colored and Black & White versions of the same title together when available",
      defaultValue: true,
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
      description: "Keep one entry per chapter number",
      defaultValue: true,
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom Mirror Domain",
      description: "Leave empty to use https://mangaraw4u.com",
      placeholder: "https://mangaraw4u.com",
      defaultValue: "",
    },
  ];
};
