// Replaced only by the native ingress build with a reviewed, immutable
// publication module. Ordinary framework builds retain the empty default.
export type EdgeBibliographyPage = Readonly<{
  country: "US" | "AU";
  locale: "en-US" | "en-AU";
  publication: string;
  html: string;
}>;
export const edgeBibliographyPages: Readonly<Record<string, EdgeBibliographyPage>> = {};
