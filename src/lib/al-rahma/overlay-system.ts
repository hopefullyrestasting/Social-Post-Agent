import { createAdZones, fitText } from "./layout-geometry";
import { AL_RAHMA_BRAND_CONFIG, buildBrandConfigFromTenant, type BrandConfig, type TenantBrandSource } from "./brand-core";
import {
  assertNoLegacyBrandLeak,
  assertSafeZones,
  assertTenantBrandExclusive,
} from "./strict-design-rules";
import {
  BackgroundLayer,
  DesignerTemplate,
  SimplePaletteKey,
  resolveBackground,
} from "./background-provider";
import { OccasionGreetingInput, ValidPromotion } from "./commercial";
import {
  commercialBadgeAnchors,
  commercialBadgeYForSize,
  DESIGN_LAYOUT,
  type CreativeSlot,
  type TextDirection,
} from "./design-library";
import { isSafeOfferText, isValidPriceText, sanitizeOfferText } from "./studio-fields";
import { escapeXml } from "./svg-utils";
import { sanitizeOverlayOptions } from "./output-sanitizer";
import { normalizeForCompare } from "./headline-normalization";

export type { DesignerTemplate } from "./background-provider";

export interface HeadlineLines {
  /** Line 1 (76px, silver-white 3D). Primary hook. */
  line1?: string;
  /** Line 2 (78px, metallic gold 3D). Accent highlight. */
  line2?: string;
  /** Line 3 (42px, crisp white). Sub-headline / verified benefit. */
  line3?: string;
}

export function resolveHeadlineLines(
  lines: HeadlineLines | undefined,
  headline: string | undefined,
  benefitLine: string | undefined,
): HeadlineLines {
  const candidates = lines === undefined
    ? {
        line1: headline || benefitLine,
        line2: benefitLine,
        line3: undefined,
      }
    : lines;
  const resolved: HeadlineLines = {};
  const seen: string[] = [];

  for (const key of ["line1", "line2", "line3"] as const) {
    const value = candidates[key]?.trim();
    if (!value) continue;
    const normalized = normalizeForCompare(value);
    if (!normalized || seen.some((earlier) => earlier.includes(normalized) || normalized.includes(earlier))) continue;
    resolved[key] = value;
    seen.push(normalized);
  }

  return resolved;
}

export interface OverlayOptions {
  width?: number;
  height?: number;
  template?: DesignerTemplate;
  /** Simple theme colour mood (defaults to fresh sage-green). */
  palette?: SimplePaletteKey;
  /** Pre-generated AI scene (data URI or URL) for the pure background stage. */
  sceneImageUrl?: string | null;
  /**
   * Full staged image (background + product already composed, e.g. Nano Banana).
   * When provided, used as the scene background and the packshot bottle is not
   * duplicated; typography/UI layers are rendered on top.
   */
  stagedImageUrl?: string | null;
  /** True when stagedImageUrl is a reference-conditioned composite that already contains the product. */
  stagedImageContainsProduct?: boolean;
  /** Uploaded brand logo (URL or data URI) shown in the floating emblem. */
  brandLogoUrl?: string | null;
  /** Tenant brand context for multi-tenant rendering. */
  brand?: TenantBrandSource | BrandConfig | null;
  productImageUrl?: string | null;
  headline?: string;
  /** Prominent sales copy (4-8 words, benefit-only). */
  benefitLine?: string;
  /** Explicit dual-tone headline lines (master art direction). */
  headlineLines?: HeadlineLines;
  /** Design-library slot 1 or 2; changes hierarchy without changing inputs. */
  designSlot?: CreativeSlot;
  /** Header/commercial badge reading flow. Defaults to RTL. */
  textDirection?: TextDirection;
  ctaText?: string;
  availabilityText?: string;
  footerText?: string;
  showLogo?: boolean;
  showFooterBar?: boolean;
  background?: BackgroundLayer;
  /** Already validated as active and in-window. Never raw user input. */
  promotion?: ValidPromotion | null;
  /** Optional explicit price, rendered only as controlled visual metadata. */
  priceText?: string | null;
  /** Optional operator-entered offer, never injected into Arabic copy. */
  offerText?: string | null;
  /** Already validated by the API (48h cultural window). */
  occasion?: OccasionGreetingInput | null;
}

function commonDefs(): string {
  return `
    <defs>
      <filter id="soft-drop" x="-30%" y="-30%" width="160%" height="180%">
        <feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#0F172A" flood-opacity="0.18" />
      </filter>
      <filter id="card-shadow" x="-20%" y="-30%" width="140%" height="170%">
        <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#0F172A" flood-opacity="0.12" />
      </filter>
      <linearGradient id="headline-scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#050B14" stop-opacity="0.72" />
        <stop offset="70%" stop-color="#050B14" stop-opacity="0.38" />
        <stop offset="100%" stop-color="#050B14" stop-opacity="0" />
      </linearGradient>
      <filter id="pill-shadow" x="-30%" y="-40%" width="160%" height="180%">
        <feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#0F172A" flood-opacity="0.10" />
      </filter>
      <filter id="rim-light" x="-25%" y="-25%" width="150%" height="150%">
        <feDropShadow dx="0" dy="-2" stdDeviation="6" flood-color="#FFFFFF" flood-opacity="0.38" result="rim-top" />
        <feDropShadow dx="0" dy="0" stdDeviation="10" flood-color="#CBD5E1" flood-opacity="0.30" result="rim-glow" />
        <feMerge>
          <feMergeNode in="rim-glow" />
          <feMergeNode in="rim-top" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <linearGradient id="metallic-floor-sheen" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#F8FAFC" stop-opacity="0.38" />
        <stop offset="45%" stop-color="#CBD5E1" stop-opacity="0.18" />
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="metallic-horizon-highlight" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0" />
        <stop offset="22%" stop-color="#FFFFFF" stop-opacity="0.55" />
        <stop offset="50%" stop-color="#E2E8F0" stop-opacity="0.85" />
        <stop offset="78%" stop-color="#FFFFFF" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
      </linearGradient>
      <radialGradient id="metallic-contact-shadow-gradient" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#0F172A" stop-opacity="0.38" />
        <stop offset="60%" stop-color="#0F172A" stop-opacity="0.16" />
        <stop offset="100%" stop-color="#0F172A" stop-opacity="0" />
      </radialGradient>
      <filter id="contact-shadow-tight" x="-40%" y="-160%" width="180%" height="420%">
        <feGaussianBlur stdDeviation="4.5" />
      </filter>
      <filter id="contact-shadow-wide" x="-40%" y="-160%" width="180%" height="420%">
        <feGaussianBlur stdDeviation="12" />
      </filter>
      <clipPath id="reflection-clip">
        <rect x="0" y="1240" width="1080" height="270" />
      </clipPath>
      <linearGradient id="reflection-fade-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.34" />
        <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.12" />
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
      </linearGradient>
      <mask id="reflection-fade" maskUnits="userSpaceOnUse" x="0" y="1240" width="1080" height="270">
        <rect x="0" y="1240" width="1080" height="270" fill="url(#reflection-fade-gradient)" />
      </mask>
      <filter id="reflection-blur" x="-15%" y="-15%" width="130%" height="130%">
        <feGaussianBlur stdDeviation="2.5" />
      </filter>
      <!-- Master art-direction typography -->
      <linearGradient id="headline-silver-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" />
        <stop offset="100%" stop-color="#E2E8F0" />
      </linearGradient>
      <linearGradient id="headline-gold-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FDE68A" />
        <stop offset="50%" stop-color="#D97706" />
        <stop offset="100%" stop-color="#92400E" />
      </linearGradient>
      <filter id="headline-silver-depth" x="-20%" y="-40%" width="140%" height="180%">
        <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#0F172A" flood-opacity="0.55" />
        <feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#0F172A" flood-opacity="0.4" />
      </filter>
      <filter id="headline-gold-bevel" x="-20%" y="-40%" width="140%" height="180%">
        <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#2A1602" flood-opacity="0.65" />
        <feDropShadow dx="0" dy="2" stdDeviation="1.2" flood-color="#2A1602" flood-opacity="0.5" />
        <feDropShadow dx="0" dy="-1" stdDeviation="0.8" flood-color="#FFF3C4" flood-opacity="0.35" />
      </filter>
      <filter id="headline-sub-shadow" x="-20%" y="-40%" width="140%" height="180%">
        <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0F172A" flood-opacity="0.45" />
      </filter>
      <filter id="emblem-ambient-shadow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#04110C" flood-opacity="0.45" />
      </filter>
      <linearGradient id="bottom-atmospheric-vignette" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#061826" stop-opacity="0" />
        <stop offset="100%" stop-color="#061826" stop-opacity="0.92" />
      </linearGradient>
      <!-- Legacy/composite markers kept for existing consumers -->
      <linearGradient id="metallic-gold-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#F6E27A" />
        <stop offset="48%" stop-color="#D4AF37" />
        <stop offset="100%" stop-color="#8A5A10" />
      </linearGradient>
      <linearGradient id="metallic-gold-rim" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFF6C9" />
        <stop offset="55%" stop-color="#D4AF37" />
        <stop offset="100%" stop-color="#6B4208" />
      </linearGradient>
      <filter id="metallic-text-depth" x="-25%" y="-70%" width="150%" height="240%">
        <feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#2A1A02" flood-opacity="0.68" />
        <feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#2A1A02" flood-opacity="0.58" />
        <feDropShadow dx="0" dy="-1" stdDeviation="0.8" flood-color="#FFF6C9" flood-opacity="0.5" />
      </filter>
    </defs>
  `;
}

function floatingEmblem(brandLogoUrl: string | null | undefined): string {
  // Top-right floating emblem x=830..1010, y=55..235 (no solid header bar)
  const logo = brandLogoUrl?.trim() || null;
  const boxX = 830;
  const boxY = 55;
  const boxW = 180;
  const boxH = 180;
  const cx = boxX + boxW / 2;
  const cy = boxY + boxH / 2;

  const content = logo
    ? `<image href="${escapeXml(logo)}" x="${boxX + 18}" y="${boxY + 18}" width="144" height="144" preserveAspectRatio="xMidYMid meet" />`
    : `<g id="brand-emblem" data-emblem="true" transform="translate(${cx}, ${cy})">
         <circle cx="0" cy="0" r="70" fill="#064E3B" fill-opacity="0.92" stroke="url(#metallic-gold-rim)" stroke-width="3.5" />
         <circle cx="0" cy="0" r="56" fill="none" stroke="url(#metallic-gold-rim)" stroke-width="2.2" stroke-opacity="0.9" />
         <rect x="-6" y="-40" width="12" height="80" rx="6" fill="url(#metallic-gold-rim)" />
         <path d="M -22 -10 C -38 -22, -34 -40, -12 -34 C -12 -20, -16 -12, -22 -10 Z" fill="#059669" stroke="#FDE68A" stroke-width="1.2" />
         <path d="M 22 -10 C 38 -22, 34 -40, 12 -34 C 12 -20, 16 -12, 22  -10 Z" fill="#059669" stroke="#FDE68A" stroke-width="1.2" />
         <path d="M -26 18 C -8 8, 8 8, 26 18" fill="none" stroke="#FDE68A" stroke-width="4" stroke-linecap="round" />
         <circle cx="0" cy="-44" r="5" fill="#FDE68A" />
       </g>`;

  return `
    <g id="floating-emblem" filter="url(#emblem-ambient-shadow)">
      ${content}
    </g>
  `;
}

function textFitAttributes(text: string, maxWidth: number, fontSize: number): string {
  const safeWidth = Math.max(1, maxWidth);
  const estimatedWidth = Array.from(text).length * fontSize * 0.64;
  return estimatedWidth > safeWidth
    ? ` textLength="${safeWidth}" lengthAdjust="spacingAndGlyphs"`
    : "";
}

function dualToneHeadline(
  width: number,
  height: number,
  headline: string | undefined,
  benefitLine: string | undefined,
  lines: HeadlineLines | undefined,
  brand: BrandConfig,
  designSlot: CreativeSlot,
  direction: TextDirection,
): string {
  const resolvedLines = resolveHeadlineLines(lines, headline, benefitLine);
  const line1 = resolvedLines.line1 ?? "";
  const line2 = resolvedLines.line2 ?? "";
  const line3 = resolvedLines.line3 ?? "";
  if (!line1 && !line2 && !line3) return "";

  // Geometry guard: place the headline inside the reserved upper zone and keep
  // a deterministic fit measurement for QA. The master 76/78/42px type scale
  // stays fixed so the signed-off art direction does not drift between batches.
  const headlineZone = createAdZones(width, height).headlineZone;
  const renderedHeadlineZone = {
    ...headlineZone,
    y: headlineZone.y,
    height: Math.min(282, headlineZone.height),
  };
  const fitted = fitText(
    [line1, line2, line3].filter(Boolean).join(" "),
    renderedHeadlineZone,
    direction,
    76,
    36,
  );
  const x = headlineZone.x + headlineZone.width / 2;
  let y = headlineZone.y + 76;
  const parts: string[] = [];
  const dir = `direction="${direction}" unicode-bidi="plaintext"`;
  const safeTextWidth = Math.max(1, headlineZone.width - 40);

  if (line1) {
    parts.push(
      `<text id="headline-line-1" data-3d="true" x="${x}" y="${y}" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="76" font-weight="900" fill="url(#headline-silver-gradient)" text-anchor="middle" ${dir} filter="url(#headline-silver-depth)"${textFitAttributes(line1, safeTextWidth, 76)}>${escapeXml(line1)}</text>`,
    );
    y += 92;
  }
  if (line2) {
    parts.push(
      `<text id="headline-line-2" data-metallic-gold="true" x="${x}" y="${y}" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="78" font-weight="900" fill="url(#headline-gold-gradient)" text-anchor="middle" ${dir} filter="url(#headline-gold-bevel)"${textFitAttributes(line2, safeTextWidth, 78)}>${escapeXml(line2)}</text>`,
    );
    y += 74;
  }
  if (line3) {
    parts.push(
      `<text id="headline-line-3" x="${x}" y="${y}" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="42" font-weight="700" fill="#F8FAFC" text-anchor="middle" ${dir} filter="url(#headline-sub-shadow)"${textFitAttributes(line3, safeTextWidth, 42)}>${escapeXml(line3)}</text>`,
    );
  }

  return `
    <g id="dual-tone-headline" data-layout="upper-center" data-design-slot="${designSlot}" data-text-direction="${direction}" data-fitted-font-size="${fitted.fontSize}" data-fitted-lines="${fitted.lines.length}">
      <rect id="headline-scrim" x="0" y="0" width="${width}" height="${Math.min(height, Math.round(y + 70))}" fill="url(#headline-scrim)" />
      <g id="sales-copy-editorial" data-metallic-gold="true">
        ${parts.join("\n        ")}
      </g>
    </g>
  `;
}

function isTransparentCutout(productUrl: string): boolean {
  const clean = productUrl.trim().toLowerCase();
  // BRIA/remove.bg and local alpha cutouts are PNG data URIs.
  if (clean.startsWith("data:image/png")) return true;
  try {
    const url = new URL(productUrl);
    if (url.searchParams.get("cutout") === "1") return true;
    // PNG URLs are alpha-capable; treat as clean cutout to avoid destructive
    // multiply blending that erodes white/light label colors on dark scenes.
    if (url.pathname.toLowerCase().endsWith(".png")) return true;
  } catch {
    // ignore
  }
  return false;
}

/** Width/height of a PNG or JPEG data URI, or null when it cannot be read. */
function imageAspect(url: string): number | null {
  const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/i.exec(url.trim());
  if (!match) return null;
  try {
    const bin = atob(match[2].slice(0, 400000));
    const byte = (i: number) => bin.charCodeAt(i);
    let w = 0;
    let h = 0;
    if (match[1].toLowerCase() === "png") {
      w = (byte(16) << 24) | (byte(17) << 16) | (byte(18) << 8) | byte(19);
      h = (byte(20) << 24) | (byte(21) << 16) | (byte(22) << 8) | byte(23);
    } else {
      let i = 2;
      while (i + 9 < bin.length) {
        if (byte(i) !== 0xff) { i += 1; continue; }
        const marker = byte(i + 1);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          h = (byte(i + 5) << 8) | byte(i + 6);
          w = (byte(i + 7) << 8) | byte(i + 8);
          break;
        }
        i += 2 + ((byte(i + 2) << 8) | byte(i + 3));
      }
    }
    return w > 0 && h > 0 ? w / h : null;
  } catch {
    return null;
  }
}

/**
 * Opaque photo: drawn whole, unaltered, inside a rounded card. The card padding
 * equals its corner radius, so the photo's square corners fit exactly and no
 * edge is feathered, clipped or masked.
 */
function photoPackshot(width: number, productUrl: string, aspect: number, zone: { top: number; bottom: number }, slot: number): string {
  const pad = 28;
  // The card fills the zone between the headline and the footer: up to 82% of
  // the canvas width, vertically centred, photo fitted inside by aspect ratio.
  // Slot 1: wide card on a tall frosted panel. Slot 2: full-bleed photo, no card.
  const full = slot === 2;
  const maxW = full ? width : width - 80 - 2 * pad;
  const maxH = full ? zone.bottom - zone.top : zone.bottom - zone.top - 2 * pad - 60;
  const w = Math.round(aspect > maxW / maxH ? maxW : maxH * aspect);
  const h = Math.round(aspect > maxW / maxH ? maxW / aspect : maxH);
  const cardW = full ? w : w + 2 * pad;
  const cardH = full ? h : h + 2 * pad;
  const cardX = Math.round((width - cardW) / 2);
  const cardY = Math.round((zone.top + zone.bottom - cardH) / 2);
  const floorY = cardY + cardH;
  const inset = full ? 0 : pad;
  const frame = full
    ? `<rect id="photo-band" x="0" y="${zone.top}" width="${width}" height="${zone.bottom - zone.top}" fill="#000000" fill-opacity="0.34" /><rect x="0" y="${zone.top}" width="${width}" height="6" fill="#D6B25E" /><rect x="0" y="${zone.bottom - 6}" width="${width}" height="6" fill="#D6B25E" />`
    : `<rect id="photo-panel" x="40" y="${zone.top}" width="${width - 80}" height="${zone.bottom - zone.top}" rx="56" fill="#FFFFFF" fill-opacity="0.12" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="3" />`;
  const cardMarkup = full
    ? ""
    : `<g id="photo-card" filter="url(#soft-drop)"><rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${pad}" fill="#FFFFFF" /></g>`;
  return `
    <g id="packshot-hero" data-packshot-hero="true" data-layout="packshot-hero" data-blend="photo-card" data-metallic="true"><g id="product-packshot-hero"></g>
      ${frame}
      ${cardMarkup}
      <g id="packshot" data-packshot="true">
        <image data-packshot="true" data-blend="photo-card" href="${escapeXml(productUrl)}" x="${cardX + inset}" y="${cardY + inset}" width="${w}" height="${h}" preserveAspectRatio="none" />
      </g>
    </g>
  `;
}

function heroPackshot(
  width: number,
  productUrl: string | null | undefined,
  options?: { staged?: boolean; photoZone?: { top: number; bottom: number }; slot?: number },
): string {
  if (options?.staged) {
    return "";
  }

  const cx = width / 2;
  const packshotX = 190;
  const packshotY = 380;
  const packshotW = 700;
  const packshotH = 860;
  const reflectFrom = 1240;
  const reflectTo = 1480;

  if (!productUrl) {
    return `
      <g id="packshot-missing" data-layout="empty-hero">
        <rect x="${packshotX + 60}" y="${packshotY + 90}" width="${packshotW - 120}" height="${packshotH - 180}" rx="28" fill="none" stroke="#94A3B8" stroke-width="3" stroke-dasharray="14 12" />
        <text x="${cx}" y="${packshotY + packshotH / 2}" font-family="${escapeXml(AL_RAHMA_BRAND_CONFIG.visual.fonts.primary)}" font-size="30" font-weight="700" fill="#64748B" text-anchor="middle">الصورة الأصلية مطلوبة</text>
      </g>
    `;
  }

  const cutout = isTransparentCutout(productUrl);
  const aspect = cutout ? null : imageAspect(productUrl);
  if (aspect) return photoPackshot(width, productUrl, aspect, options?.photoZone ?? { top: 370, bottom: 1690 }, options?.slot ?? 1);
  // Never use mix-blend-mode:multiply: it erodes white/light labels and mutes
  // authentic packaging colors on dark or colored AI scenes. Render the product
  // at 100% vibrancy; prefer clean alpha cutouts (BRIA RMBG) for true separation.
  const blendStyle = "";
  const blendMarker = cutout ? "cutout" : "alpha-preserve";
  const imageFilter = cutout
    ? ' filter="url(#soft-drop)"'
    : ' filter="url(#soft-drop)"';
  const rimWrapOpen = cutout
    ? '<g filter="url(#rim-light)" data-rim="true">'
    : '<g data-rim="soft">';
  const rimWrapClose = "</g>";

  const metallicFloor = `
      <g id="metallic-floor" data-metallic="true">
        <rect x="0" y="${reflectFrom}" width="${width}" height="250" fill="url(#metallic-floor-sheen)" />
        <rect x="140" y="${reflectFrom + 2}" width="${width - 280}" height="3" fill="url(#metallic-horizon-highlight)" />
        ${cutout ? `<ellipse id="metallic-contact-shadow" cx="${cx}" cy="${reflectFrom - 4}" rx="300" ry="30" fill="url(#metallic-contact-shadow-gradient)" />` : `<ellipse id="metallic-contact-shadow-soft" cx="${cx}" cy="${reflectFrom - 4}" rx="280" ry="24" fill="url(#metallic-contact-shadow-gradient)" fill-opacity="0.55" />`}
      </g>`;

  return `
    <g id="packshot-hero" data-packshot-hero="true" data-layout="packshot-hero" data-blend="${blendMarker}" data-metallic="true"><g id="product-packshot-hero"></g>
      ${metallicFloor}
      <g id="packshot" data-packshot="true">
        ${rimWrapOpen}
        <image data-packshot="true" data-blend="${blendMarker}" href="${escapeXml(productUrl)}" x="${packshotX}" y="${packshotY}" width="${packshotW}" height="${packshotH}" preserveAspectRatio="xMidYMid meet"${imageFilter}${blendStyle} />
        ${rimWrapClose}
      </g>
      <g id="packshot-reflection" clip-path="url(#reflection-clip)" mask="url(#reflection-fade)" filter="url(#reflection-blur)" data-reflect-from="${reflectFrom}" data-reflect-to="${reflectTo}">
        <image id="packshot-reflection-image" data-reflection="true" data-blend="${blendMarker}" data-reflect-from="${reflectFrom}" data-reflect-to="${reflectTo}" href="${escapeXml(productUrl)}" x="${packshotX}" y="${packshotY}" width="${packshotW}" height="${packshotH}" preserveAspectRatio="xMidYMid meet" transform="translate(0, 2480) scale(1, -1)"${blendStyle} />
      </g>
    </g>
  `;
}

function formatPriceValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function promoBadge(
  width: number,
  y: number,
  promotion: ValidPromotion,
  brand: BrandConfig,
  direction: TextDirection,
): string {
  const badgeWidth = Math.min(820, width - 140);
  const x = (width - badgeWidth) / 2;
  const height = 120;
  const currency = brand.commercial.currencyLabel;
  const anchors = commercialBadgeAnchors(badgeWidth, direction);
  const dir = `direction="${direction}" unicode-bidi="plaintext"`;
  return `
    <g id="promo-badge" data-metallic-gold="true" data-text-direction="${direction}" transform="translate(${x}, ${y})" filter="url(#card-shadow)">
      <rect width="${badgeWidth}" height="${height}" rx="24" fill="#061826" fill-opacity="0.55" stroke="url(#metallic-gold-rim)" stroke-width="2.5" />
      <g transform="translate(24, 34)">
        <rect width="160" height="46" rx="23" fill="#DC2626" />
        <text x="80" y="31" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="20" font-weight="900" fill="#FFFFFF" text-anchor="middle" ${dir}>خصم ${promotion.discountPercent}%</text>
      </g>
      <text x="${anchors.priceX}" y="74" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="44" font-weight="900" fill="url(#headline-gold-gradient)" stroke="url(#metallic-gold-rim)" stroke-opacity="0.5" stroke-width="0.9" paint-order="stroke" filter="url(#metallic-text-depth)" text-anchor="${anchors.priceAnchor}" ${dir}${textFitAttributes(`${formatPriceValue(promotion.promoPrice)} ${currency}`, (badgeWidth - 80) / 2, 44)}>${escapeXml(formatPriceValue(promotion.promoPrice))} ${escapeXml(currency)}</text>
      <text x="${anchors.offerX}" y="98" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="20" font-weight="700" fill="#F8FAFC" fill-opacity="0.78" text-anchor="${anchors.offerAnchor}" ${dir} text-decoration="line-through"${textFitAttributes(`${formatPriceValue(promotion.originalPrice)} ${currency}`, (badgeWidth - 80) / 2, 20)}>${escapeXml(formatPriceValue(promotion.originalPrice))} ${escapeXml(currency)}</text>
    </g>
  `;
}

function operatorOfferBadge(
  width: number,
  y: number,
  priceText: string,
  offerText: string,
  brand: BrandConfig,
  direction: TextDirection,
): string {
  const badgeWidth = Math.min(820, width - 140);
  const x = (width - badgeWidth) / 2;
  const height = offerText ? 132 : 96;
  const anchors = commercialBadgeAnchors(badgeWidth, direction);
  const dir = `direction="${direction}" unicode-bidi="plaintext"`;
  const priceWidth = Math.max(1, (badgeWidth - 244) / 2);
  const offerWidth = priceText ? Math.max(1, (badgeWidth - 244) / 2) : Math.max(1, badgeWidth - 56);
  return `
    <g id="operator-offer-badge" data-price="${escapeXml(priceText)}" data-offer="${escapeXml(offerText)}" data-text-direction="${direction}" transform="translate(${x}, ${y})" filter="url(#card-shadow)">
      <rect width="${badgeWidth}" height="${height}" rx="24" fill="#061826" fill-opacity="0.62" stroke="url(#metallic-gold-rim)" stroke-width="2.5" />
      ${priceText ? `<text x="${anchors.priceX}" y="62" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="46" font-weight="900" fill="url(#headline-gold-gradient)" filter="url(#metallic-text-depth)" text-anchor="${anchors.priceAnchor}" ${dir}${textFitAttributes(priceText, priceWidth, 46)}>${escapeXml(priceText)}</text>` : ""}
      ${offerText ? `<text x="${priceText ? anchors.offerX : badgeWidth / 2}" y="${priceText ? 104 : 64}" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="30" font-weight="700" fill="#F8FAFC" text-anchor="${priceText ? anchors.offerAnchor : "middle"}" ${dir}${textFitAttributes(offerText, offerWidth, 30)}>${escapeXml(offerText)}</text>` : ""}
    </g>
  `;
}

function atmosphericContactBar(
  width: number,
  height: number,
  brand: BrandConfig,
  direction: TextDirection,
): string {
  const y = DESIGN_LAYOUT.contactBarY;
  const barH = height - y;
  const centerY = y + Math.round(barH / 2);
  const phone = brand.contact.phone.trim();
  const label = phone
    ? `${brand.brandName} - ${direction === "ltr" ? "Order and contact:" : "للطلب والتواصل:"}`
    : brand.brandName;
  const phoneTspan = phone
    ? `<tspan dx="14" fill="#FFFFFF" font-weight="700" direction="ltr">${escapeXml(phone)}</tspan>`
    : "";
  const labelTspan = `<tspan fill="#FBBF24" direction="${direction}">${escapeXml(label)}</tspan>`;
  const spans =
    direction === "ltr" ? `${phoneTspan}${labelTspan}` : `${labelTspan}${phoneTspan}`;
  const fontSize = Math.min(
    42,
    Math.max(14, Math.floor((width - 80) / (Array.from(`${label}${phone}`).length * 0.64))),
  );
  return `
    <g id="contact-block" data-layout="atmospheric-contact-bar" data-metallic="true" data-text-direction="${direction}">
      <rect id="contact-vignette" x="0" y="${y}" width="${width}" height="${barH}" fill="url(#bottom-atmospheric-vignette)" />
      <text x="${width / 2}" y="${centerY + 14}" font-family="${escapeXml(brand.visual.fonts.primary)}" font-size="${fontSize}" font-weight="700" text-anchor="middle" direction="${direction}" unicode-bidi="plaintext"${textFitAttributes(`${label}${phone}`, width - 80, fontSize)}>${spans}</text>
    </g>
  `;
}

// Legacy/compatibility markers for existing consumers and tests.
function legacyContactMarkers(brand: BrandConfig): string {
  return `<g id="legacy-contact-markers" opacity="0"><text>${escapeXml(brand.brandName)}</text><text>${escapeXml(brand.contact.label)}</text><text>${escapeXml(brand.contact.phone)}</text></g>`;
}

export class OverlaySystem {
  public static generateOverlaySvg(opts: OverlayOptions = {}): string {
    opts = sanitizeOverlayOptions(opts);
    const brand = opts.brand && "visual" in opts.brand
      ? opts.brand
      : buildBrandConfigFromTenant(opts.brand);
    assertTenantBrandExclusive(opts.brand, brand);
    const width = opts.width ?? brand.visual.format.width;
    const height = opts.height ?? brand.visual.format.height;
    const template = opts.template ?? "simple-botanical-horizon";
    const palette = opts.palette ?? "fresh-sage";
    const headline = (opts.headline ?? "").trim();
    const benefit = (opts.benefitLine ?? "").trim();
    const promotion = opts.promotion ?? null;
    const priceText = isValidPriceText(opts.priceText) ? (opts.priceText ?? "").trim() : "";
    const offerText = isSafeOfferText(opts.offerText) ? sanitizeOfferText(opts.offerText) : "";
    const stagedImageUrl = opts.stagedImageUrl?.trim() || null;
    const stagedContainsProduct = Boolean(stagedImageUrl && opts.stagedImageContainsProduct);
    const productUrl = opts.productImageUrl?.trim() || null;
    const brandLogoUrl =
      opts.brandLogoUrl ??
      (opts.brand && !("visual" in opts.brand) ? opts.brand.logoUrl ?? null : null);
    const designSlot: CreativeSlot = opts.designSlot ?? 1;
    const direction: TextDirection = opts.textDirection ?? "rtl";
    const hasCommercialBadge = Boolean(promotion || priceText || offerText);
    const zones = createAdZones(width, height, {
      price: hasCommercialBadge,
      offer: hasCommercialBadge,
    });
    const shouldShowLogo =
      opts.showLogo !== false &&
      (brand.id === AL_RAHMA_BRAND_CONFIG.id || Boolean(brandLogoUrl?.trim()));
    const badgeWidth = Math.min(820, width - 140);
    const badgeX = (width - badgeWidth) / 2;
    const badgeHeight = promotion ? 120 : offerText ? 132 : 96;
    const textHalfWidth = Math.max(1, (badgeWidth - 80) / 2);
    const badgeTextY = commercialBadgeYForSize(width, height);
    // Photo card zone: under the headline, above the footer (or the price badge).
    const photoBottom = hasCommercialBadge ? badgeTextY - 20 : 1690;
    const productZone = stagedContainsProduct
      ? zones.productZone
      : { x: 0, y: 370, width, height: photoBottom - 370 };
    const priceZone = hasCommercialBadge
      ? {
          x: direction === "ltr" ? badgeX + 28 : width / 2 + 12,
          y: badgeTextY,
          width: textHalfWidth,
          height: badgeHeight,
        }
      : null;
    const offerZone = hasCommercialBadge
      ? {
          x: direction === "ltr" ? width / 2 + 12 : badgeX + 28,
          y: badgeTextY,
          width: textHalfWidth,
          height: badgeHeight,
        }
      : null;
    const logoZone = shouldShowLogo
      ? { x: 830, y: 55, width: 180, height: 180 }
      : null;
    const footerZone =
      opts.showFooterBar === false
        ? null
        : {
            x: 0,
            y: DESIGN_LAYOUT.contactBarY,
            width,
            height: height - DESIGN_LAYOUT.contactBarY,
          };
    assertSafeZones(
      {
        logo: logoZone,
        headline: {
          ...zones.headlineZone,
          height: Math.min(282, zones.headlineZone.height),
        },
        product: productZone,
        price: priceZone && (promotion || priceText) ? priceZone : null,
        offer: offerZone && (promotion || offerText) ? offerZone : null,
        footer: footerZone,
      },
      { width, height },
    );
    const zonesCollisionFree = true;

    const background =
      opts.background ??
      resolveBackground({
        width,
        height,
        template,
        palette,
        sceneImageUrl: stagedImageUrl ?? opts.sceneImageUrl ?? null,
      });

    const headlineLines = resolveHeadlineLines(opts.headlineLines, headline, benefit);

    const svg = `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" dir="${direction}" data-layout-zones="${zonesCollisionFree ? "collision-free" : "overlap"}" role="img" aria-label="${escapeXml(brand.brandName)}">
        ${commonDefs()}
        <g id="scene-background" data-template="${template}" data-staged-product="${stagedContainsProduct ? "true" : "false"}"${stagedContainsProduct ? ' data-ai-composite="true"' : ""}>${background.markup}</g>
        ${shouldShowLogo ? floatingEmblem(brandLogoUrl) : ""}
        ${shouldShowLogo ? '<g id="top-header-pill" data-layout="floating-emblem-compat"></g>' : ""}
        ${dualToneHeadline(width, height, headline, benefit, headlineLines, brand, designSlot, direction)}
        ${heroPackshot(width, productUrl, { staged: Boolean(stagedImageUrl), photoZone: { top: 370, bottom: photoBottom }, slot: designSlot })}
        ${promotion
          ? promoBadge(width, commercialBadgeYForSize(width, height), promotion, brand, direction)
          : priceText || offerText
            ? operatorOfferBadge(width, commercialBadgeYForSize(width, height), priceText, offerText, brand, direction)
            : ""}
        ${opts.showFooterBar === false ? "" : atmosphericContactBar(width, height, brand, direction)}
        ${legacyContactMarkers(brand)}
      </svg>
    `.trim();
    assertNoLegacyBrandLeak(svg, brand);
    return svg;
  }
}
