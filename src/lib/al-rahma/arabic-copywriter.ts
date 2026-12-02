import { buildBrandConfigFromTenant, type BrandConfig, type TenantBrandSource } from "./brand-core";
import type { CreativeSlot } from "./design-library";
import {
  resolveIndustryArtDirection,
  type ProductVisualCommercialBrief,
} from "./product-visual-brief";
import { sanitizeGeneratedCopy } from "./output-sanitizer";
import {
  assertNoLegacyBrandLeak,
  assertTenantBrandExclusive,
  cleanMarketingText,
  pickMarketingText,
} from "./strict-design-rules";
import { resolveSalesLine } from "./studio-fields";

/**
 * Locale-safe copy for the pro designer WhatsApp Status composer.
 *
 * Rules enforced here:
 * - No prices, discounts, urgency or shipping promises.
 * - Benefits/usage lines are only rendered from claims the caller already
 *   verified against a source (see `product-research-verifier`).
 * - Sales copy shown on creative is short, locale-appropriate and deterministic.
 * - Output is deterministic so the same product + variant always produces the
 *   same creative (no `Math.random`).
 */

export type PostAngle =
  | "product_features"
  | "beauty_routine"
  | "combo_deal"
  | "product_information";

export type WarehouseStockStatus = "in_stock" | "out_of_stock" | "unknown";

export type CopyVariant = 1 | 2;

export interface ProductDetails {
  title: string;
  category: string;
  features?: string[];
  badgeText?: string;
  sourceUrl?: string;
  verificationStatus?: string;
  /** Claim text already verified against a verified source. */
  verifiedBenefits?: string[];
  /** Usage text already verified against a verified source. */
  verifiedUsage?: string[];
  /** Authentic packshot URL. Required by the composer. */
  productImageUrl?: string | null;
  /** Segmentation output used only as an alpha mask; never as visible RGB. */
  productAlphaMaskUrl?: string | null;
  /** SHA-256 of the exact source image bytes. */
  productSourceSha256?: string | null;
  warehouseStockStatus?: WarehouseStockStatus;
  /** Optional operator-owned, claim-free sales phrase. */
  salesLine?: string | null;
  /** Guarded vision brief; only its claim-free shortSalesLine may affect copy. */
  visualBrief?: ProductVisualCommercialBrief | null;
  /** Optional explicit price. Rendered as controlled visual metadata only. */
  price?: number | null;
  /** Optional operator-owned offer metadata. Never injected into copy. */
  offerText?: string | null;
}

export interface CopyOptions {
  variant?: CopyVariant;
  hookIndex?: number;
  ctaIndex?: number;
  /** In-window cultural greeting prepended to the post body. */
  occasionGreeting?: string;
  /** Tenant brand context for dynamic multi-tenant copy. */
  brand?: TenantBrandSource | BrandConfig | null;
  /** Design-library creative slot; selects the complementary claim-free hook. */
  designSlot?: CreativeSlot;
  /** Explicit copy language, independent of the brand's display name. */
  locale?: "ar" | "en";
}

export interface GeneratedArabicCopy {
  headline: string;
  hook: string;
  /** Prominent sales copy (4-9 words) shown on the creative. */
  benefitLine: string;
  body: string;
  cta: string;
  ctaShort: string;
  hashtags: string[];
  /** Ready-to-copy Egyptian Arabic caption: Hook + 3 benefits + CTA + hashtags. */
  socialCaption: string;
  fullPostText: string;
}

const CTA_TEMPLATES: Record<string, [string, string]> = {
  ar: [
    "للطلب والاستفسار: اتصل بنا على {{phone}} أو ابعتلنا رسالة على واتساب.",
    "عايز يعرف تفاصيل أكتر؟ تواصل معنا على {{phone}}.",
  ],
  en: [
    "To request and inquire: call us at {{phone}} or send us a message on WhatsApp.",
    "Want to know more details? Contact us at {{phone}}.",
  ],
};

const CTA_SHORT_TEMPLATES: Record<string, [string, string]> = {
  ar: [
    "اطلب عبر واتساب",
    "تواصل معنا الآن",
  ],
  en: [
    "Request via WhatsApp",
    "Contact us now",
  ],
};

function renderTemplate(template: string, brand: BrandConfig): string {
  const values: Record<string, string> = {
    brand: brand.brandName,
    phone: brand.contact.phone,
  };

  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

function clean(items: string[] | undefined): string[] {
  return Array.from(
    new Set(
      (items ?? [])
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    ),
  );
}

function isArabicLocale(brand: BrandConfig, locale?: "ar" | "en"): boolean {
  if (locale) return locale === "ar";
  const brandName = (brand.brandName || "").trim();
  return /[\u0600-\u06FF]/.test(brandName);
}

function localizedText(
  value: string | null | undefined,
  isArLocale: boolean,
  fallback = "",
): string {
  const text = value?.trim() ?? "";
  if (!text || (!isArLocale && /[\u0600-\u06FF]/.test(text))) return fallback;
  return text;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function clampWords(text: string, min: number, max: number, isArLocale: boolean): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.length > max) return words.slice(0, max).join(" ");
  if (words.length >= min) return words.join(" ");

  // Pad deterministically with generic commercial words when too short.
  const fillers = isArLocale ? ["من", "مخزن", "منتج", "بجودة", "مميزة", "لك", "الآن", "متاح"] : ["from", "store", "product", "quality", "premium", "for", "now", "available"];
  const result = [...words];
  for (const filler of fillers) {
    if (result.length >= min) break;
    if (!result.includes(filler)) result.push(filler);
  }
  // If still short (unlikely), repeat safe generic tail
  while (result.length < min) result.push(isArLocale ? "الآن" : "now");
  return result.slice(0, max).join(" ");
}

function categoryLabel(
  category: string,
  isArLocale: boolean,
  fallback?: string,
): string {
  const normalized = localizedText(category, isArLocale).replaceAll("_", " ");
  const localeFallback = fallback ?? (isArLocale ? "منتجات متنوعة" : "Product category");
  return cleanMarketingText(normalized, localeFallback);
}

function deriveSalesCopy(
  product: ProductDetails,
  variant: CopyVariant,
  brand: BrandConfig,
  locale?: "ar" | "en",
): string {
  // Sales copy MUST come only from verified benefit claims or category/value propositions.
  // Never use usage instructions.
  const isArLocale = isArabicLocale(brand, locale);
  const artDirection = product.visualBrief?.artDirection ??
    resolveIndustryArtDirection(brand.activity, product.category, product.title);
  const localeCode = isArLocale ? "ar" : "en";
  const benefits = clean(product.verifiedBenefits)
    .map((item) => localizedText(item, isArLocale))
    .filter(Boolean)
    .map((item) => cleanMarketingText(item, ""))
    .filter(Boolean);
  const category = categoryLabel(product.category, isArLocale, artDirection.label[localeCode]);
  const name = pickMarketingText(
    [
      localizedText(product.badgeText, isArLocale),
      localizedText(product.title, isArLocale, isArLocale ? "" : "Product"),
    ],
    category,
  )
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
  const salesLine = cleanMarketingText(
    localizedText(resolveSalesLine(product), isArLocale),
    "",
  );

  const candidates: string[] = [
    benefits[0] ?? "",
    benefits[1] ?? benefits[0] ?? "",
    salesLine,
  ];

  candidates.push(...artDirection.benefitFallbacks[localeCode]);

  candidates.push(`${name} ${category}`.trim());

  const usableCandidates = candidates.map((item) => item.trim()).filter(Boolean);
  const picked =
    usableCandidates[(variant - 1) % usableCandidates.length] ??
    (isArLocale ? `جودة ${category} مميزة` : `Quality ${category} Premium`);
  return clampWords(picked, 4, 8, isArLocale);
}

function buildHeadline(
  product: ProductDetails,
  brand: BrandConfig,
  locale?: "ar" | "en",
): string {
  const isArLocale = isArabicLocale(brand, locale);
  const profile = product.visualBrief?.artDirection ??
    resolveIndustryArtDirection(brand.activity, product.category, product.title);
  const salesLine = cleanMarketingText(
    localizedText(resolveSalesLine(product), isArLocale),
    "",
  );
  if (salesLine) {
    return salesLine;
  }
  const raw = pickMarketingText(
    [
      localizedText(product.badgeText, isArLocale),
      localizedText(product.title, isArLocale, isArLocale ? "" : "Product"),
    ],
    categoryLabel(product.category, isArLocale, profile.label[isArLocale ? "ar" : "en"]),
  );
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return raw;
  const category = categoryLabel(product.category, isArLocale, profile.label[isArLocale ? "ar" : "en"]);
  return `${raw} ${category}`.trim();
}

function deriveSocialBenefits(
  product: ProductDetails,
  salesCopy: string,
  brand: BrandConfig,
  locale?: "ar" | "en",
): [string, string, string] {
  const verified = clean(product.verifiedBenefits);
  const isArLocale = isArabicLocale(brand, locale);
  const profile = product.visualBrief?.artDirection ??
    resolveIndustryArtDirection(brand.activity, product.category, product.title);
  const localeCode = isArLocale ? "ar" : "en";
  const safeVerified = verified
    .map((item) => localizedText(item, isArLocale))
    .filter(Boolean)
    .map((item) => cleanMarketingText(item, ""))
    .filter(Boolean);
  const safeFallbacks = isArLocale
    ? [
        clampWords(salesCopy, 4, 8, true),
        ...profile.benefitFallbacks.ar,
      ]
    : [
        clampWords(salesCopy, 4, 8, false),
        ...profile.benefitFallbacks.en,
      ]
      .map((s) => s.trim())
      .filter(Boolean);

  const items: string[] = [];
  for (const b of safeVerified) {
    if (items.length >= 3) break;
    if (!items.includes(b)) items.push(b);
  }
  for (const f of safeFallbacks) {
    if (items.length >= 3) break;
    if (!items.includes(f)) items.push(f);
  }
  while (items.length < 3) {
    items.push(profile.benefitFallbacks[localeCode][items.length % 2]);
  }
  return [items[0], items[1], items[2]];
}

export class ArabicCopywriter {
  public static generatePost(
    product: ProductDetails,
    angle: PostAngle = "product_information",
    options: CopyOptions = {},
  ): GeneratedArabicCopy {
    void angle;
    const brandOpt = options.brand as Record<string, unknown> | BrandConfig | TenantBrandSource | null | undefined;
    const brand = (brandOpt && "brandName" in brandOpt && "visual" in brandOpt
      ? (brandOpt as unknown as BrandConfig)
      : buildBrandConfigFromTenant(brandOpt as TenantBrandSource | null | undefined));
    assertTenantBrandExclusive(brandOpt as TenantBrandSource | BrandConfig | null | undefined, brand);
    // Compute locale once for consistent use throughout this function
    const isArLocale = isArabicLocale(brand, options.locale);
    const variant: CopyVariant = options.variant ?? 1;
    const ctaIndex = (options.ctaIndex ?? variant - 1) % (isArLocale ? 2 : 2);
    const hasPhone = Boolean(brand.contact.phone.trim());
    const hasWhatsapp = Boolean(brand.contact.whatsappUrl.trim());
    const cta = hasPhone
      ? hasWhatsapp
        ? renderTemplate(isArLocale ? CTA_TEMPLATES.ar[0] : CTA_TEMPLATES.en[0]!, brand)
        : isArLocale
          ? `للطلب والاستفسار اتصل بنا على ${brand.contact.phone}.`
          : `To request and inquire: call us at ${brand.contact.phone}.`
      : hasWhatsapp
        ? (isArLocale ? "للطلب والاستفسار ابعتلنا رسالة على واتساب." : "For requests and inquiries, send us a message on WhatsApp.")
        : "";
    const ctaShort = hasWhatsapp
      ? renderTemplate(isArLocale ? CTA_SHORT_TEMPLATES.ar[ctaIndex]! : CTA_SHORT_TEMPLATES.en[ctaIndex]!, brand)
      : hasPhone
        ? (isArLocale ? `تواصل معنا على ${brand.contact.phone}` : `Contact us at ${brand.contact.phone}`)
        : "";

    const benefitLine = deriveSalesCopy(product, variant, brand, options.locale);
    const headline = buildHeadline(product, brand, options.locale);
    const profile = product.visualBrief?.artDirection ??
      resolveIndustryArtDirection(brand.activity, product.category, product.title);
    const locale = isArLocale ? "ar" : "en";
    const category = categoryLabel(product.category, isArLocale, profile.label[locale]);
    const greeting = localizedText(options.occasionGreeting, isArLocale);
    const facts = clean(product.features)
      .map((feature) => localizedText(feature, isArLocale))
      .filter(Boolean)
      .map((feature) => `• ${feature}`);
    const usageFacts = clean(product.verifiedUsage)
      .map((item) => localizedText(item, isArLocale))
      .filter(Boolean)
      .map((item) => `• ${item}`);
    const designSlot: CreativeSlot = options.designSlot ?? (variant === 2 ? 2 : 1);
    const brandForCopy = localizedText(
      isArLocale ? brand.brandName : brand.brandNameEnglish || brand.brandName,
      isArLocale,
      isArLocale ? "علامتنا" : "our store",
    );
    const hook = profile.copyHooks[locale][designSlot - 1]
      .replaceAll("{{brand}}", brandForCopy);
    const details = [
      category ? (isArLocale ? `القسم: ${category}` : `Category: ${category}`) : "",
      ...facts,
      ...(usageFacts.length ? [(isArLocale ? "طريقة الاستخدام الموثّقة:" : "Verified usage:"), ...usageFacts] : []),
      localizedText(product.sourceUrl, isArLocale)
        ? (isArLocale ? `مصدر المعلومة: ${product.sourceUrl?.trim()}` : `Source: ${product.sourceUrl?.trim()}`)
        : "",
    ].filter(Boolean);

    const body = [greeting, hook, benefitLine, ...details, cta]
      .filter(Boolean)
      .join("\n\n");
    const specificHashtags = [
      category ? `#${category.replace(/\s+/g, "_")}` : "",
      headline ? `#${headline.split(/\s+/)[0]}` : "",
    ].filter(Boolean);
    const brandHashtags = (brand.hashtags || [])
      .map((hashtag) => localizedText(hashtag, isArLocale))
      .filter(Boolean);
    const hashtags = Array.from(
      new Set([...specificHashtags, ...brandHashtags]),
    ).slice(0, 15);
    const fullPostText = `${headline}\n\n${body}\n\n${hashtags.join(" ")}`;

    // Safety: ensure benefitLine is 4-9 words
    const finalBenefit = clampWords(benefitLine, 4, 8, isArLocale);
    const socialBenefits = deriveSocialBenefits(product, finalBenefit, brand, options.locale);
    const socialCaption = [
      hook,
      ...socialBenefits.map((b) => `• ${b}`),
      ctaShort,
      hashtags.join(" "),
    ]
      .filter(Boolean)
      .join("\n");

    const safeCopy = sanitizeGeneratedCopy({
      headline,
      hook,
      benefitLine: finalBenefit,
      body,
      cta,
      ctaShort,
      hashtags,
      socialCaption,
      fullPostText,
    }, isArLocale ? "ar" : "en");

    assertNoLegacyBrandLeak(safeCopy.fullPostText, brand);
    assertNoLegacyBrandLeak(safeCopy.socialCaption, brand);
    return safeCopy;
  }

  public static countWords(text: string): number {
    return countWords(text);
  }
}
