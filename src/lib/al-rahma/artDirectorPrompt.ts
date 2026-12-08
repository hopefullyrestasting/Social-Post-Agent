export type ArtDirectorDirection = "rtl" | "ltr";
export type ArtDirectorAspectRatio = "9:16" | "1:1";
export type ArtDirectorStylePreset =
  | "coastal-sunlit-stone-caustics"
  | "botanical-horizon-reflection"
  | "noir-basalt-golden-rim"
  | "architectural-brand-frame";

export interface ArtDirectorPromptInput {
  productCategory: string;
  dominantColors: string[];
  aspectRatio: ArtDirectorAspectRatio;
  textDirection: ArtDirectorDirection;
  stylePreset: ArtDirectorStylePreset;
}

const STYLE_DIRECTIONS: Record<ArtDirectorStylePreset, string> = {
  "coastal-sunlit-stone-caustics":
    "sunlit coastal limestone, warm sea-glass reflections, natural golden-hour light",
  "botanical-horizon-reflection":
    "fresh botanical atmosphere, sage-toned light, a restrained reflective stone surface",
  "noir-basalt-golden-rim":
    "dark basalt texture, precise amber rim light, controlled cinematic contrast",
  "architectural-brand-frame":
    "quiet architectural stone geometry, restrained gold accents, polished professional lighting",
};

function safeCategory(value: string): string {
  const clean = value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return clean || "consumer product";
}

function safeColors(colors: string[]): string[] {
  return colors
    .filter((color) => /^#[0-9A-F]{6}$/i.test(color))
    .slice(0, 3)
    .map((color) => color.toUpperCase());
}

export function buildArtDirectorPrompt(input: ArtDirectorPromptInput): string {
  const colors = safeColors(input.dominantColors);
  const palette = colors.length > 0 ? colors.join(", ") : "neutral stone and charcoal";
  const direction =
    input.textDirection === "rtl"
      ? "Place the empty product staging pedestal/surface within the LEFT THIRD, x: 20%-40%. Reserve the RIGHT 60% (x: 40%-100%) and the entire TOP HEADER as clean, uncluttered, low-contrast negative space."
      : "Place the empty product staging pedestal/surface within the RIGHT THIRD, x: 60%-80%. Reserve the LEFT 60% (x: 0%-60%) and the entire TOP HEADER as clean, uncluttered, low-contrast negative space.";

  return [
    `Create a premium commercial background plate in ${input.aspectRatio} aspect ratio.`,
    `Style direction: ${STYLE_DIRECTIONS[input.stylePreset]}.`,
    `Product category: ${safeCategory(input.productCategory)}.`,
    `Use these extracted package colors only as restrained environmental accents: ${palette}.`,
    direction,
    "The staging surface must be visibly horizontal, stable, and empty; the authentic product will be composited there afterward.",
    "Keep all typography-safe zones smooth, quiet, evenly lit, low-detail, and low-contrast. Keep the top header especially open.",
    "Background plate only: do not generate a product, bottle, package, logo, brand mark, text, letters, numbers, symbols, watermark, label, badge, or signage.",
    "Do not include floating objects, suspended props, particles, or decorative items in the background.",
    "No visual element may cross into the reserved negative-space zones.",
  ].join(" ");
}
