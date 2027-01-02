import { ProviderContext, SettingsField } from "../types";

export const getSettingsSchema = async function ({
  providerContext,
}: {
  providerContext: ProviderContext;
}): Promise<SettingsField[]> {
  void providerContext;
  return [
    {
      key: "baseUrlOverride",
      type: "text",
      label: "Custom MovieRulz Mirror",
      description: "Override https://www.5movierulz.equipment if the domain changes",
      placeholder: "https://www.5movierulz.equipment",
      defaultValue: "",
    },
  ];
};
