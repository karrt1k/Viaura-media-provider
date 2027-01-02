import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "preferredHost",
      type: "select",
      label: "Preferred Host",
      description: "Prioritize GoFile direct stream or GDFlix Workers",
      options: [
        { label: "Auto (Best Direct Link)", value: "auto" },
        { label: "GoFile Direct", value: "gofile" },
        { label: "GDFlix / Workers", value: "gdflix" },
      ],
      defaultValue: "auto",
    },
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom BollyFlix Mirror",
      description: "Override https://new.bollyflix.ng if the domain changes",
      placeholder: "https://new.bollyflix.ng",
      defaultValue: "",
    },
  ];
};
