import { buildBrandConfigFromTenant, type BrandConfig, type TenantBrandSource } from "./brand-core";
import { creativeSlotRecipe, type CreativeSlot } from "./design-library";
import type { ProductVisualCommercialBrief } from "./product-visual-brief";
import {
  assertNoLegacyBrandLeak,
  assertTenantBrandExclusive,
  cleanMarketingText,
  pickMarketingText,
} from "./strict-design-rules";
import { resolveSalesLine } from "./studio-fields";

/**
 * Arabic copy for the pro designer WhatsApp Status composer.
 *
 * Rules enforced here:
 * - No prices, discounts, urgency or shipping promises.
 * - Benefits/usage lines are only rendered from claims the caller already
 *   verified against a source (see `product-research-verifier`).
 * - Sales copy shown on creative is short, punchy Egyptian commercial Arabic,
 *   strictly 4 to 8 words.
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

function isArabicLocale(brand: BrandConfig): boolean {
  // Detect if the active brand/tenant locale is Arabic based on brand name presence
  // and configured language. A brand with Arabic brandName indicates Arabic locale.
  const brandName = (brand.brandName || "").trim();
  const brandNameEnglish = (brand.brandNameEnglish || "").trim();
  // If brandName is Arabic (non-ASCII) or brandNameEnglish is used for English locale
  const isArabicName = /[\u0600-\u06FF]/.test(brandName);
  const isEnglishName = /^[A-Za-z0-9\s]+$/.test(brandNameEnglish) && brandNameEnglish.length > 0;
  return isArabicName || (!isEnglishName && !isArabicName ? false : isArabicName);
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

function categoryLabel(category: string, isArLocale: boolean): string {
  const normalized = (category || "").trim().replaceAll("_", " ");
  const fallback = isArLocale ? "Product category" : "منتجات متنوعة";
  return cleanMarketingText(normalized, fallback);
}

function deriveSalesCopy(
  product: ProductDetails,
  variant: CopyVariant,
  brand: BrandConfig,
): string {
  // Sales copy MUST come only from verified benefit claims or category/value propositions.
  // Never use usage instructions.
  const benefits = clean(product.verifiedBenefits)
    .map((item) => cleanMarketingText(item, ""))
    .filter(Boolean);
  const category = categoryLabel(product.category, isArLocale);
  const name = pickMarketingText(
    [product.badgeText, product.title],
    category,
  )
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
  const salesLine = cleanMarketingText(resolveSalesLine(product), "");

  const isArLocale = isArabicLocale(brand);

  const candidates: string[] = [
    benefits[0] ?? "",
    benefits[1] ?? benefits[0] ?? "",
    salesLine,
  ];

  // Add locale-appropriate fallback candidates
  if (isArLocale) {
    candidates.push(`جودة ${category} مميزة`);
    candidates.push(`عناية مميزة من ${brand.brandName}`);
  } else {
    candidates.push(`Quality ${category} Premium`);
    candidates.push(`Premium care from ${brand.brandNameEnglish || brand.brandName}`);
  }

  candidates.push(`${name} ${category}`.trim());

  const picked = candidates[variant - 1] ?? candidates[0] ?? (isArLocale ? `جودة ${category} مميزة` : `Quality ${category} Premium`);
  return clampWords(picked, 4, 8, isArLocale);
}

function buildHeadline(product: ProductDetails): string {
  const salesLine = cleanMarketingText(resolveSalesLine(product), "");
  if (salesLine) {
    return salesLine;
  }
  const raw = pickMarketingText(
    [product.badgeText, product.title],
    categoryLabel(product.category, isArLocale),
  );
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return raw;
  const category = categoryLabel(product.category);
  return `${raw} ${category}`.trim();
}

function deriveSocialBenefits(
  product: ProductDetails,
  salesCopy: string,
  brand: BrandConfig,
): [string, string, string] {
  const verified = clean(product.verifiedBenefits);
  const category = categoryLabel(product.category, isArLocale);
  const safeVerified = verified
    .map((item) => cleanMarketingText(item, ""))
    .filter(Boolean);
  const isArLocale = isArabicLocale(brand);
  const safeFallbacks = isArLocale
    ? [
        clampWords(salesCopy, 4, 8),
        `جودة موثّقة في ${category}`,
        `اختيار موثّق من ${brand.brandName}`,
      ]
    : [
        clampWords(salesCopy, 4, 8),
        `Verified quality in ${category}`,
        `Verified selection from ${brand.brandNameEnglish || brand.brandName}`,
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
  while (items.length < 3) items.push(isArLocale ? `اختيار موثّق من ${brand.brandName}` : `Verified selection from ${brand.brandNameEnglish || brand.brandName}`);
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
    const isArLocale = isArabicLocale(brand);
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
        ? "للطلب والاستفسار ابعتلنا رسالة على واتساب."
        : "";
    const ctaShort = hasWhatsapp
      ? renderTemplate(CTA_SHORT_TEMPLATES[ctaIndex]!, brand)
      : hasPhone
        ? `تواصل معنا على ${brand.contact.phone}`
        : "";

    const benefitLine = deriveSalesCopy(product, variant, brand);
    const headline = buildHeadline(product);
    const category = categoryLabel(product.category, isArLocale);
    const greeting = (options.occasionGreeting ?? "").trim();
    const facts = clean(product.features).map((feature) => `• ${feature}`);
    const usageFacts = clean(product.verifiedUsage).map((item) => `• ${item}`);
    const designSlot: CreativeSlot = options.designSlot ?? (variant === 2 ? 2 : 1);
    const hook = renderTemplate(
      creativeSlotRecipe(designSlot).copyHookTemplate,
      brand,
    );
    const details = [
      category ? `القسم: ${category}` : "",
      ...facts,
      ...(usageFacts.length ? ["طريقة الاستخدام الموثّقة:", ...usageFacts] : []),
      product.sourceUrl?.trim()
        ? `مصدر المعلومة: ${product.sourceUrl.trim()}`
        : "",
    ].filter(Boolean);

    const body = [greeting, hook, benefitLine, ...details, cta]
      .filter(Boolean)
      .join("\n\n");
    const specificHashtags = [
      category ? `#${category.replace(/\s+/g, "_")}` : "",
      headline ? `#${headline.split(/\s+/)[0]}` : "",
    ].filter(Boolean);
    const hashtags = Array.from(
      new Set([...specificHashtags, ...(brand.hashtags || [])]),
    ).slice(0, 15);
    const fullPostText = `${headline}\n\n${body}\n\n${hashtags.join(" ")}`;

    // Safety: ensure benefitLine is 4-9 words
    const finalBenefit = clampWords(benefitLine, 4, 8, isArLocale);
    const socialBenefits = deriveSocialBenefits(product, finalBenefit, brand);
    const socialCaption = [
      hook,
      ...socialBenefits.map((b) => `• ${b}`),
      ctaShort,
      hashtags.join(" "),
    ]
      .filter(Boolean)
      .join("\n");

    assertNoLegacyBrandLeak(fullPostText, brand);
    assertNoLegacyBrandLeak(socialCaption, brand);

    return {
      headline,
      hook,
      benefitLine: finalBenefit,
      body,
      cta,
      ctaShort,
      hashtags,
      socialCaption,
      fullPostText,
    };
  }

  public static countWords(text: string): number {
    return countWords(text);
  }
}
