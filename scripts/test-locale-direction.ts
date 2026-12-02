import assert from "node:assert/strict";
import { ProductionEngine } from "../src/lib/al-rahma/production-engine";
import { buildStudioSalesLine } from "../src/lib/al-rahma/studio-fields";

const product = {
  title: "Ceramic mug",
  category: "home",
  verificationStatus: "verified",
  verifiedBenefits: [],
  verifiedUsage: [],
  productImageUrl: null,
  warehouseStockStatus: "in_stock",
  salesLine: "Everyday ceramic mug",
  price: 199,
  offerText: "20% off",
} as never;

for (const [locale, rtl, dir] of [["en", false, "ltr"], ["ar-EG", true, "rtl"]] as const) {
  const variants = ProductionEngine.executeVariants({
    product,
    promotion: null,
    occasion: null,
    today: "2026-12-01",
    brand: { brandName: "Nova Home", industry: "Home", locale, rtl, currency: "EGP" },
  } as never);
  for (const variant of variants) {
    assert.ok(variant.svgOverlay.includes(`dir="${dir}"`), `${locale} svg dir`);
    assert.ok(variant.svgOverlay.includes('id="headline-scrim"'));
    assert.ok(!/\b(from|now|store)"?$/i.test(variant.copy.benefitLine.trim()), "no padded filler word");
    if (locale === "en") assert.ok(!/[ابتثجحخدذرزسشصضطظعغفقكلمنهويةى]/.test(variant.copy.headline + variant.copy.benefitLine));
  }
}
assert.equal(buildStudioSalesLine({ locale: "en" }), "Carefully chosen for you");
assert.equal(buildStudioSalesLine({}), "منتج مختار بعناية لك");
console.log("locale/direction tests passed");
