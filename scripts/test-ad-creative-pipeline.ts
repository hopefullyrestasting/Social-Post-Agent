import assert from "node:assert/strict";
import {
  buildArtDirectorPrompt,
  type ArtDirectorPromptInput,
} from "../src/lib/al-rahma/artDirectorPrompt";
import { dominantColorsFromRgba } from "../src/lib/al-rahma/productCutoutService";
import { composeAdCreative } from "../functions/api/ai/adCompositor";

const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
new DataView(png.buffer).setUint32(16, 100);
new DataView(png.buffer).setUint32(20, 200);
const cutoutDataUrl = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;

const promptInput: ArtDirectorPromptInput = {
  productCategory: "perfume",
  dominantColors: ["#123456", "#abcdef", "#AABBCC"],
  aspectRatio: "9:16",
  textDirection: "rtl",
  stylePreset: "coastal-sunlit-stone-caustics",
};

const rtlPrompt = buildArtDirectorPrompt(promptInput);
assert.match(rtlPrompt, /LEFT THIRD, x: 20%-40%/);
assert.match(rtlPrompt, /RIGHT 60%/);
assert.match(rtlPrompt, /TOP HEADER/);
assert.match(rtlPrompt, /letters, numbers, symbols, watermark/i);
assert.match(rtlPrompt, /floating objects/i);
assert.match(rtlPrompt, /#123456, #ABCDEF, #AABBCC/);

const ltrPrompt = buildArtDirectorPrompt({
  ...promptInput,
  textDirection: "ltr",
  aspectRatio: "1:1",
});
assert.match(ltrPrompt, /RIGHT THIRD, x: 60%-80%/);
assert.match(ltrPrompt, /LEFT 60%/);
assert.doesNotMatch(ltrPrompt, /LEFT THIRD, x: 20%-40%/);

const colors = dominantColorsFromRgba(
  new Uint8ClampedArray([
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
    0, 0, 255, 255,
    0, 255, 0, 0,
  ]),
);
assert.equal(colors.length, 3);
assert.equal(colors[0], "#FF0000");

async function testCompositor(): Promise<void> {
  const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
  const result = await composeAdCreative(
    {
      AI: {
        run: async (model, input) => {
          calls.push({ model, input });
          return png;
        },
      },
    },
    {
      cutoutDataUrl,
      productCategory: "perfume",
      dominantColors: ["#123456", "#ABCDEF", "#AABBCC"],
      aspectRatio: "9:16",
      textDirection: "rtl",
      stylePreset: "coastal-sunlit-stone-caustics",
      seed: 42,
    },
  );
  assert.equal(result.provider, "workers-ai-flux");
  assert.equal(result.model, "@cf/black-forest-labs/flux-1-schnell");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.model, "@cf/black-forest-labs/flux-1-schnell");
  assert.equal(calls[0]?.input.width, 768);
  assert.equal(calls[0]?.input.height, 1280);
  assert.equal(calls[0]?.input.num_steps, 4);
  assert.equal(calls[0]?.input.seed, 42);
  const composed = Buffer.from(result.image.split(",")[1] ?? "", "base64").toString("utf8");
  assert.match(composed, /width="768" height="1280"/);
  assert.match(composed, /data:image\/png;base64,/);
  assert.match(composed, /contact-shadow/);
  assert.match(composed, /ambient-occlusion/);

  const squareCalls: Array<{ model: string; input: Record<string, unknown> }> = [];
  const square = await composeAdCreative(
    {
      AI: {
        run: async (model, input) => {
          squareCalls.push({ model, input });
          return null;
        },
      },
    },
    {
      cutoutDataUrl,
      productCategory: "skincare",
      dominantColors: ["#123456", "#ABCDEF", "#AABBCC"],
      aspectRatio: "1:1",
      textDirection: "ltr",
      stylePreset: "botanical-horizon-reflection",
      seed: 7,
    },
  );
  assert.equal(square.provider, "deterministic-cutout");
  assert.equal(squareCalls.length, 2);
  assert.deepEqual(
    squareCalls.map(({ model }) => model),
    [
      "@cf/black-forest-labs/flux-1-schnell",
      "@cf/black-forest-labs/flux-2-klein-4b",
    ],
  );
  assert.equal(squareCalls[0]?.input.width, 1024);
  assert.equal(squareCalls[0]?.input.height, 1024);
  assert.equal(squareCalls[1]?.input.num_steps, 4);
  assert.match(square.fallbackReason ?? "", /deterministic blank plate/);
  const squareSvg = Buffer.from(square.image.split(",")[1] ?? "", "base64").toString("utf8");
  assert.match(squareSvg, /width="1024" height="1024"/);
  assert.match(squareSvg, /x="614\.40"/);

  console.log("Ad creative pipeline tests passed: RTL/LTR prompt zones, zero-text rules, deterministic color extraction, Workers AI model order/dimensions/steps, transparent compositing, and recorded fallback.");
}

void testCompositor().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
