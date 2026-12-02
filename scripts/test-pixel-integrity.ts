import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import { OverlaySystem } from "../src/lib/al-rahma/overlay-system";
import { verifyEmbeddedPackshotHashes } from "../src/lib/al-rahma/export";

const WIDTH = 1080;
const HEIGHT = 1920;
const SOURCE_SIZE = 6;
const BACKGROUND = { r: 201, g: 20, b: 52 };

function pngDataUri(png: PNG): string {
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

function makeSource(color: { r: number; g: number; b: number }): PNG {
  const png = new PNG({ width: SOURCE_SIZE, height: SOURCE_SIZE });
  for (let offset = 0; offset < png.data.length; offset += 4) {
    png.data[offset] = color.r;
    png.data[offset + 1] = color.g;
    png.data[offset + 2] = color.b;
    png.data[offset + 3] = 255;
  }
  return png;
}

function makeMask(): PNG {
  const png = new PNG({ width: SOURCE_SIZE, height: SOURCE_SIZE });
  for (let y = 0; y < SOURCE_SIZE; y += 1) {
    for (let x = 0; x < SOURCE_SIZE; x += 1) {
      const offset = (y * SOURCE_SIZE + x) * 4;
      png.data[offset] = 255;
      png.data[offset + 1] = 255;
      png.data[offset + 2] = 255;
      png.data[offset + 3] = x >= 1 && x <= 4 && y >= 1 && y <= 4 ? 255 : 0;
    }
  }
  return png;
}

function colorAt(png: PNG, x: number, y: number) {
  const offset = (y * png.width + x) * 4;
  return {
    r: png.data[offset],
    g: png.data[offset + 1],
    b: png.data[offset + 2],
    a: png.data[offset + 3],
  };
}

async function renderIntegrityFixture(
  color: { r: number; g: number; b: number },
  direction: "rtl" | "ltr",
): Promise<void> {
  const source = PNG.sync.write(makeSource(color));
  const original = `data:image/png;base64,${source.toString("base64")}`;
  const mask = pngDataUri(makeMask());
  const sourceSha256 = createHash("sha256").update(source).digest("hex");
  const svg = OverlaySystem.generateOverlaySvg({
    width: WIDTH,
    height: HEIGHT,
    productImageUrl: original,
    productAlphaMaskUrl: mask,
    productSourceSha256: sourceSha256,
    headline: direction === "rtl" ? "اختبار سلامة المنتج" : "Product integrity test",
    benefitLine: direction === "rtl" ? "لون أصلي ثابت" : "Original color preserved",
    textDirection: direction,
    background: {
      provider: "deterministic-studio",
      requestedProvider: "deterministic-studio",
      kind: "image",
      template: "simple-botanical-horizon",
      markup: `<rect width="${WIDTH}" height="${HEIGHT}" fill="rgb(${BACKGROUND.r},${BACKGROUND.g},${BACKGROUND.b})" />`,
    },
  });

  assert.match(svg, /data-immutable-source="true"/);
  assert.match(svg, new RegExp(`data-source-sha256="${sourceSha256}"`));
  assert.match(svg, /mask-type="alpha"/);
  assert.doesNotMatch(svg, /data-reflection="true"/);
  await verifyEmbeddedPackshotHashes(svg);

  const rendered = new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
  const finalPng = PNG.sync.read(rendered);
  const visibleSourcePixel = colorAt(finalPng, 482, 823);
  assert.deepEqual(
    visibleSourcePixel,
    { ...color, a: 255 },
    `The ${direction} final image must preserve the original RGB at a fully masked source pixel.`,
  );

  const transparentMaskPixel = colorAt(finalPng, 248, 399);
  assert.equal(transparentMaskPixel.a, 255);
  for (const channel of ["r", "g", "b"] as const) {
    assert.ok(
      Math.abs(transparentMaskPixel[channel] - BACKGROUND[channel]) <= 2,
      `Transparent mask pixels must reveal the background (${channel} channel).`,
    );
  }

  const tampered = svg.replace(original, pngDataUri(makeSource({ r: 250, g: 1, b: 1 })));
  await assert.rejects(
    verifyEmbeddedPackshotHashes(tampered),
    /SHA-256 verification failed/,
    "A changed source payload must fail integrity verification.",
  );
}

async function run() {
  const samples = [
    { r: 28, g: 104, b: 196 },
    { r: 48, g: 158, b: 92 },
    { r: 184, g: 92, b: 34 },
  ];
  for (const sample of samples) {
    await renderIntegrityFixture(sample, "rtl");
    await renderIntegrityFixture(sample, "ltr");
  }
  console.log("Pixel integrity tests passed: 6 final SVG renders preserved source RGB, applied alpha masks, and rejected tampered hashes.");
}

void run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});