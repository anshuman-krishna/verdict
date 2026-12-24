import vocabulary from "../data/reportVocabulary.json";

export const BAND_LABELS: Record<string, string> = Object.fromEntries(
  vocabulary.bands.map((band) => [band.slug, band.label]),
);
export const BAND_COLORS: Record<string, string> = Object.fromEntries(
  vocabulary.bands.map((band) => [band.slug, band.color]),
);
export const ROSETTE = vocabulary.rosette;

export const UNKNOWN_BAND_COLOR = "#4C5C52";
