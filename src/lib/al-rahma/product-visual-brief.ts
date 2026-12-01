import { isRawFilename } from "./strict-design-rules";

export type LightingMood = "warm" | "cool-studio" | "high-contrast" | "natural-daylight";
export type SurfaceFinish = "matte" | "glossy" | "metallic" | "glass" | "textile" | "mixed";
export type IndustryArtDirectionId =
  | "cosmetics-perfumes"
  | "food-beverage"
  | "fashion-apparel"
  | "home-decor-electronics"
  | "general";
export type CopyLocale = "ar" | "en";

export interface IndustryArtDirection {
  id: IndustryArtDirectionId;
  label: Record<CopyLocale, string>;
  lighting: string;
  surfaces: string;
  composition: string;
  negativeSpace: string;
  copyHooks: Record<CopyLocale, [string, string]>;
  benefitFallbacks: Record<CopyLocale, [string, string]>;
}

const INDUSTRY_ART_DIRECTIONS: Record<IndustryArtDirectionId, IndustryArtDirection> = {
  "cosmetics-perfumes": {
    id: "cosmetics-perfumes",
    label: { ar: "العناية والعطور", en: "cosmetics and fragrance" },
    lighting: "soft directional daylight with refined glass highlights and a restrained warm rim",
    surfaces: "tactile travertine, honed stone, clear glass, or softly reflective metal",
    composition: "one authentic hero product, upright and label-forward, with shallow editorial depth",
    negativeSpace: "keep the top logo safe area uncluttered and reserve the lower copy and contact zones beneath the product",
    copyHooks: {
      ar: ["اختيار عناية يليق بتفاصيل يومك من {{brand}}.", "لمسة عناية مميزة من {{brand}}."],
      en: ["Thoughtful care for your everyday routine from {{brand}}.", "A considered beauty pick from {{brand}}."],
    },
    benefitFallbacks: {
      ar: ["اختيارات عناية تناسب يومك", "تفاصيل عناية تستحق الاختيار"],
      en: ["Thoughtful care for everyday routines", "Considered beauty picks for you"],
    },
  },
  "food-beverage": {
    id: "food-beverage",
    label: { ar: "الأطعمة والمشروبات", en: "food and beverage" },
    lighting: "fresh natural daylight with appetizing soft highlights and true-to-life color",
    surfaces: "natural wood, ceramic, linen, stone, or other food-safe tactile surfaces",
    composition: "a clear product-first frame with restrained serving context and no invented ingredients",
    negativeSpace: "keep the top logo safe area clear and reserve quiet copy and contact zones beneath the product",
    copyHooks: {
      ar: ["اختيارات مذاق تناسب لحظاتك من {{brand}}.", "تفاصيل شهية لوقتك من {{brand}}."],
      en: ["Thoughtful flavors for everyday moments from {{brand}}.", "A fresh choice for your table from {{brand}}."],
    },
    benefitFallbacks: {
      ar: ["اختيارات مذاق تناسب يومك", "تفاصيل شهية لكل لحظة"],
      en: ["Thoughtful flavors for everyday moments", "Fresh choices for your table"],
    },
  },
  "fashion-apparel": {
    id: "fashion-apparel",
    label: { ar: "الأزياء والملابس", en: "fashion and apparel" },
    lighting: "soft directional editorial light with natural fabric texture and controlled contrast",
    surfaces: "woven textiles, matte stone, brushed wood, or clean garment display materials",
    composition: "show the authentic garment or accessory clearly, with a confident editorial crop",
    negativeSpace: "leave the top logo safe area open and keep copy and contact zones below the product visually calm",
    copyHooks: {
      ar: ["اختيار يعبر عن ذوقك من {{brand}}.", "تفاصيل أسلوب مميزة من {{brand}}."],
      en: ["Personal style for every day from {{brand}}.", "A considered look from {{brand}}."],
    },
    benefitFallbacks: {
      ar: ["اختيارات أسلوب تناسب ذوقك", "تفاصيل مميزة تكمل إطلالتك"],
      en: ["Personal style for every day", "Considered details for your look"],
    },
  },
  "home-decor-electronics": {
    id: "home-decor-electronics",
    label: { ar: "المنزل والديكور والإلكترونيات", en: "home, decor, and electronics" },
    lighting: "balanced natural or cool studio light with legible details and controlled reflections",
    surfaces: "honest wood, matte stone, neutral textiles, or clean technical surfaces",
    composition: "show the complete authentic item in a believable room or workspace, without added interfaces",
    negativeSpace: "keep the top logo safe area free of props and the lower copy and contact zones below the product calm",
    copyHooks: {
      ar: ["تفاصيل عملية تضيف ليومك من {{brand}}.", "اختيار مناسب لمساحتك من {{brand}}."],
      en: ["Useful details for everyday living from {{brand}}.", "A considered choice for your space from {{brand}}."],
    },
    benefitFallbacks: {
      ar: ["تفاصيل عملية تناسب احتياجك", "اختيارات مميزة لمساحتك اليومية"],
      en: ["Useful details for everyday living", "Considered choices for your space"],
    },
  },
  general: {
    id: "general",
    label: { ar: "المنتجات العامة", en: "general products" },
    lighting: "balanced natural studio light with clear color and one soft grounding shadow",
    surfaces: "neutral matte stone, wood, or restrained tactile surfaces suited to the product",
    composition: "one authentic product as the clear hero, with realistic scale and minimal supporting props",
    negativeSpace: "reserve the top logo safe area and keep the copy and contact zones below the product visually quiet",
    copyHooks: {
      ar: ["اختار المنتج المناسب ليك من {{brand}}.", "نظرة تانية لمنتج مميز من {{brand}}."],
      en: ["Find a product for your needs from {{brand}}.", "A considered product pick from {{brand}}."],
    },
    benefitFallbacks: {
      ar: ["اختيارات مميزة تناسب احتياجك", "منتجات مختارة لتفاصيل يومك"],
      en: ["Quality products for everyday life", "Considered products for your needs"],
    },
  },
};

export interface ProductVisualCommercialBrief {
  identity: string; primaryFunction: string; category: string; industry: string;
  dominantTones: string[]; surfaceFinish: SurfaceFinish; palette: string[];
  lightingMood: LightingMood; shortSalesLine: string; language: "ar" | "en" | "ms" | "fr" | "de" | "zh";
  artDirection: IndustryArtDirection;
}

const INDUSTRY_GUARDS: Record<string, string[]> = {
  automotive: ["beauty", "cosmetic", "spa", "skincare"],
  industrial: ["beauty", "cosmetic", "spa", "skincare"],
  beauty: ["engine", "automotive", "mechanical", "industrial"],
};

function clean(value: unknown, max = 160): string {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/\s+/g, " ").slice(0, max);
  return text && !isRawFilename(text) ? text : "";
}
function list(value: unknown, max = 5): string[] {
  return Array.isArray(value) ? value.map(item => clean(item, 40)).filter(Boolean).slice(0, max) : [];
}
function mood(value: unknown): LightingMood {
  return ["warm", "cool-studio", "high-contrast", "natural-daylight"].includes(String(value))
    ? value as LightingMood : "cool-studio";
}
function finish(value: unknown): SurfaceFinish {
  return ["matte", "glossy", "metallic", "glass", "textile", "mixed"].includes(String(value))
    ? value as SurfaceFinish : "mixed";
}
export function isIndustryCompatible(industry: string, category: string, identity: string): boolean {
  const text = `${category} ${identity}`.toLowerCase();
  return !(INDUSTRY_GUARDS[industry.toLowerCase()] ?? []).some(forbidden => text.includes(forbidden));
}
export function resolveIndustryArtDirection(
  industry: string,
  category = "",
  identity = "",
): IndustryArtDirection {
  const industryText = industry.toLowerCase().replace(/[_-]+/g, " ");
  const productText = `${category} ${identity}`.toLowerCase().replace(/[_-]+/g, " ");
  const has = (pattern: RegExp) => pattern.test(industryText) || pattern.test(productText);

  if (has(/cosmetic|beauty|skincare|skin care|haircare|hair care|perfume|fragrance|makeup|عطر|تجميل|بشرة|شعر|مكياج|عناية/)) {
    return INDUSTRY_ART_DIRECTIONS["cosmetics-perfumes"];
  }
  if (has(/food|beverage|drink|bakery|grocery|restaurant|snack|coffee|tea|طعام|غذاء|مشروب|مخبز|قهوة|شاي|مأكولات/)) {
    return INDUSTRY_ART_DIRECTIONS["food-beverage"];
  }
  if (has(/fashion|apparel|clothing|garment|shoes|footwear|accessor|ملابس|أزياء|ازياء|أحذية|موضة/)) {
    return INDUSTRY_ART_DIRECTIONS["fashion-apparel"];
  }
  if (has(/home|decor|interior|furniture|electronic|appliance|device|homeware|منزل|ديكور|أثاث|الكترون|إلكترون|أجهزة/)) {
    return INDUSTRY_ART_DIRECTIONS["home-decor-electronics"];
  }
  return INDUSTRY_ART_DIRECTIONS.general;
}

export function parseProductVisualBrief(raw: unknown, language: ProductVisualCommercialBrief["language"], fallback: Pick<ProductVisualCommercialBrief, "identity" | "category" | "industry">): ProductVisualCommercialBrief {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const fallbackIdentity = clean(fallback.identity) || "منتج موثّق";
  const fallbackCategory = clean(fallback.category) || "general";
  const fallbackIndustry = clean(fallback.industry) || "general";
  const identity = clean(value.identity) || fallbackIdentity;
  const category = clean(value.category) || fallbackCategory;
  const industry = clean(value.industry) || fallbackIndustry;
  const compatible = isIndustryCompatible(industry, category, identity);
  const artDirection = resolveIndustryArtDirection(industry, compatible ? category : fallbackCategory, identity);
  return {
    identity, category: compatible ? category : fallbackCategory, industry,
    primaryFunction: clean(value.primaryFunction) || "Product benefit requires verification",
    dominantTones: list(value.dominantTones),
    surfaceFinish: finish(value.surfaceFinish),
    palette: list(value.palette).length ? list(value.palette) : ["#FFFFFF", "#1D4ED8", "#2563EB"],
    lightingMood: mood(value.lightingMood),
    shortSalesLine: clean(value.shortSalesLine, 110) || identity,
    language,
    artDirection,
  };
}
export function visualBriefPrompt(language: ProductVisualCommercialBrief["language"], industry: string): string {
  const direction = resolveIndustryArtDirection(industry);
  return `Return JSON only. Analyze the product itself, never the background. Identify its function, category, dominant tones, surface finish, and a harmonious palette. Keep the industry context as ${industry}; do not substitute an unrelated setting. Art direction: ${direction.lighting}; ${direction.surfaces}; ${direction.composition}. ${direction.negativeSpace}. Write a truthful short sales line in ${language}; never invent a price, discount, or claim.`;
}

/** Safely reads an optional context brief without treating arrays/null as data. */
export function optionalProductVisualBrief(
  value: unknown,
  language: ProductVisualCommercialBrief["language"],
  fallback: Pick<ProductVisualCommercialBrief, "identity" | "category" | "industry">,
): ProductVisualCommercialBrief | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return parseProductVisualBrief(value, language, fallback);
}
