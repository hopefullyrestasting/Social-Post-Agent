import {
  isSafeOfferText,
  isValidPriceText,
  sanitizeOfferText,
} from "./studio-fields";
import { normalizeForCompare } from "./headline-normalization";
import type { OverlayOptions } from "./overlay-system";

export interface GeneratedCopyFields {
  headline: string;
  hook: string;
  benefitLine: string;
  body: string;
  cta: string;
  ctaShort: string;
  hashtags: string[];
  socialCaption: string;
  fullPostText: string;
}

export type CopyLocale = "ar" | "en";

export function containsArabicScript(value: string): boolean {
  return /\p{Script=Arabic}/u.test(value);
}

function collapse(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

function safeText(value: string, locale: CopyLocale, fallback: string, maxLength: number): string {
  let text = collapse(value);
  if (!text || (locale === "en" && containsArabicScript(text))) text = fallback;
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, maxLength);
  const lastSpace = clipped.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLength * 0.6) ? clipped.slice(0, lastSpace) : clipped).trim();
}

function safeOptionalText(value: string, locale: CopyLocale, maxLength: number): string {
  const text = collapse(value);
  if (!text || (locale === "en" && containsArabicScript(text))) return "";
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, maxLength);
  const lastSpace = clipped.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLength * 0.6) ? clipped.slice(0, lastSpace) : clipped).trim();
}

function benefitFallback(locale: CopyLocale): string {
  return locale === "ar"
    ? "اكتشف تفاصيل المنتج قبل اختيارك"
    : "Explore product details before choosing";
}

function safeBenefit(value: string, locale: CopyLocale): string {
  const normalized = safeText(value, locale, "", 240);
  const words = normalized.split(/\s+/).filter(Boolean);
  if (words.length >= 4 && words.length <= 8) return normalized;
  if (words.length > 8) return words.slice(0, 8).join(" ");
  return benefitFallback(locale);
}

function safeParagraphs(value: string, locale: CopyLocale): string {
  return value
    .split(/\n+/)
    .map((paragraph) => collapse(paragraph))
    .filter((paragraph) => paragraph && (locale === "ar" || !containsArabicScript(paragraph)))
    .join("\n\n");
}

export function sanitizeGeneratedCopy<T extends GeneratedCopyFields>(
  copy: T,
  locale: CopyLocale,
): T {
  const fallbackHeadline = locale === "ar" ? "منتج مميز لك" : "Featured product";
  const fallbackHook = locale === "ar" ? "اختيار مناسب من علامتنا التجارية." : "Discover a product from our store.";
  const fallbackCta = locale === "ar" ? "تواصل معنا للاستفسار." : "Contact us for product details.";
  const fallbackCtaShort = locale === "ar" ? "تواصل معنا" : "Contact us";
  const headline = safeText(copy.headline, locale, fallbackHeadline, 100);
  const hook = safeText(copy.hook, locale, fallbackHook, 160);
  const benefitLine = safeBenefit(copy.benefitLine, locale);
  const body = safeParagraphs(copy.body, locale) || [hook, benefitLine].join("\n\n");
  const cta = safeOptionalText(copy.cta, locale, 180) ||
    (copy.cta && locale === "en" && containsArabicScript(copy.cta) ? fallbackCta : "");
  const ctaShort = safeOptionalText(copy.ctaShort, locale, 60) ||
    (copy.ctaShort && locale === "en" && containsArabicScript(copy.ctaShort) ? fallbackCtaShort : "");
  const hashtags = copy.hashtags
    .map((tag) => safeText(tag, locale, "", 60))
    .filter((tag) => tag.startsWith("#") && (locale === "ar" || !containsArabicScript(tag)))
    .slice(0, 15);
  const safeHashtags = hashtags.length
    ? hashtags
    : locale === "ar"
      ? ["#منتجات", "#اختيارات", "#تسوق"]
      : ["#products", "#quality", "#shopping"];
  const socialLines = safeParagraphs(copy.socialCaption, locale);
  const socialCaption = socialLines || [
    hook,
    `• ${benefitLine}`,
    ctaShort,
    safeHashtags.join(" "),
  ].filter(Boolean).join("\n\n");
  const fullPostText = [headline, body, safeHashtags.join(" ")].filter(Boolean).join("\n\n");

  return {
    ...copy,
    headline,
    hook,
    benefitLine,
    body,
    cta,
    ctaShort,
    hashtags: safeHashtags,
    socialCaption,
    fullPostText,
  };
}

function safeOverlayText(value: string | null | undefined, locale: CopyLocale, maxLength: number): string {
  if (!value) return "";
  const normalized = collapse(value);
  if (!normalized || (locale === "en" && containsArabicScript(normalized))) return "";
  if (normalized.length <= maxLength) return normalized;
  const clipped = normalized.slice(0, maxLength);
  const lastSpace = clipped.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLength * 0.6) ? clipped.slice(0, lastSpace) : clipped).trim();
}

function overlayLocale(options: OverlayOptions): CopyLocale {
  const brand = options.brand;
  if (!brand) return "ar";
  const brandName = brand && "brandName" in brand ? brand.brandName : "";
  return !brandName || containsArabicScript(brandName) ? "ar" : "en";
}

export function sanitizeOverlayOptions<T extends OverlayOptions>(options: T): T {
  const locale = overlayLocale(options);
  const width = Math.max(500, options.width ?? 1080);
  const badgeWidth = Math.min(820, width - 140);
  const rawPrice = options.priceText ?? "";
  const normalizedPrice = collapse(rawPrice);
  const priceWidth = Math.max(1, (badgeWidth - 244) / 2);
  const priceFits = isValidPriceText(normalizedPrice) &&
    normalizedPrice.length <= Math.min(24, Math.floor((priceWidth / (46 * 0.64)) * 1.35)) &&
    (locale === "ar" || !containsArabicScript(normalizedPrice));
  const priceText = priceFits ? normalizedPrice : "";

  const rawOffer = options.offerText ?? "";
  const normalizedOffer = sanitizeOfferText(rawOffer);
  const offerWidth = priceText
    ? Math.max(1, (badgeWidth - 244) / 2)
    : Math.max(1, badgeWidth - 56);
  const offerFits = isSafeOfferText(normalizedOffer) &&
    normalizedOffer.length <= Math.min(100, Math.floor((offerWidth / (30 * 0.64)) * 1.35)) &&
    (locale === "ar" || !containsArabicScript(normalizedOffer));

  const safeHeadline = safeOverlayText(options.headline, locale, 100);
  const seenHeadlineLines: string[] = [];
  const sanitizeDistinctHeadlineLine = (value: string | undefined): string | undefined => {
    const line = safeOverlayText(value, locale, 80);
    const normalized = normalizeForCompare(line);
    if (!normalized || seenHeadlineLines.some((seen) => seen.includes(normalized))) return undefined;
    seenHeadlineLines.push(normalized);
    return line;
  };
  const headlineLines = options.headlineLines
    ? {
        line1: sanitizeDistinctHeadlineLine(options.headlineLines.line1),
        line2: sanitizeDistinctHeadlineLine(options.headlineLines.line2),
        line3: sanitizeDistinctHeadlineLine(options.headlineLines.line3),
      }
    : undefined;

  return {
    ...options,
    headline: safeHeadline,
    benefitLine: safeOverlayText(options.benefitLine, locale, 100),
    headlineLines,
    priceText: priceText || null,
    offerText: offerFits ? normalizedOffer : null,
    ctaText: safeOverlayText(options.ctaText, locale, 80),
    availabilityText: safeOverlayText(options.availabilityText, locale, 80),
    footerText: safeOverlayText(options.footerText, locale, 120),
  };
}
