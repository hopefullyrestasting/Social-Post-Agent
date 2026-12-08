import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveHeroImage, readImageSize } from "../functions/api/ai/resolve-product-image";

function jpeg(width: number, height: number, size = 9000): Uint8Array {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03], 0);
  return bytes;
}

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(9000).fill(3);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 0);
  bytes.set([width >>> 24, (width >> 16) & 255, (width >> 8) & 255, width & 255], 16);
  bytes.set([height >>> 24, (height >> 16) & 255, (height >> 8) & 255, height & 255], 20);
  return bytes;
}

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const dataUri = (bytes: Uint8Array, mime = "image/jpeg") => `data:${mime};base64,${toBase64(bytes)}`;

const upload = jpeg(600, 900);
const product = { id: "p1", name_arabic: "ناين بي إم", name_english: "9PM", brand_arabic: "أفنان", image_url: dataUri(upload) };

interface DbOptions {
  site?: string | null;
  cached?: { image_url: string; source_url: string | null; verification_status: string } | null;
}
function fakeDb(options: DbOptions = {}) {
  const writes: string[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () => {
          if (sql.includes("FROM products p")) {
            return { p_ar: "ناين بي إم", p_en: "9PM", b_ar: "أفنان", b_en: "Afnan", site: options.site ?? null, tenant: "t1" };
          }
          return options.cached ?? null;
        },
        run: async () => {
          writes.push(sql);
          return {};
        },
      }),
    }),
  };
  return { db: db as unknown as D1Database, writes };
}

const realFetch = globalThis.fetch;
let fetched: string[] = [];
function mockFetch(candidate: Uint8Array) {
  fetched = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    fetched.push(url);
    if (url.includes("api.tavily.com")) {
      return new Response(
        JSON.stringify({ results: [{ url: "https://afnan.example/p/9pm" }], images: ["https://afnan.example/img/9pm-front.jpg"] }),
        { status: 200 },
      );
    }
    if (url.endsWith(".jpg")) return new Response(candidate, { status: 200, headers: { "content-type": "image/jpeg" } });
    return new Response("<html></html>", { status: 200 });
  }) as typeof fetch;
}
function aiSaying(reply: Record<string, boolean>) {
  return { run: async () => ({ response: JSON.stringify(reply) }) };
}

async function main() {
  // Header parsing.
  assert.deepEqual(readImageSize(jpeg(1200, 900)), { width: 1200, height: 900 });
  assert.deepEqual(readImageSize(png(1000, 1500)), { width: 1000, height: 1500 });
  assert.equal(readImageSize(new Uint8Array(50)), null);

  // Offline, no keys, no DB: degrades to the uploaded photo.
  globalThis.fetch = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const offline = await resolveHeroImage({}, product);
  assert.equal(offline.path, "raw-upload");
  assert.equal(offline.imageUrl, product.image_url);
  assert.equal(offline.generative, false);
  assert.equal(offline.cutoutApplied, false);

  // Kill switch: no network at all.
  mockFetch(jpeg(1200, 1200));
  const off = await resolveHeroImage({ HERO_RESOLVE: "off", TAVILY_API_KEY: "k" }, product);
  assert.equal(off.path, "raw-upload");
  assert.equal(fetched.length, 0, "HERO_RESOLVE=off must not search");

  // Broken D1 never throws.
  const broken = { prepare: () => { throw new Error("no such table"); } } as unknown as D1Database;
  const brokenDb = await resolveHeroImage({ DB: broken }, product);
  assert.equal(brokenDb.path, "raw-upload");

  // Official-site packshot is embedded byte for byte, and cached.
  const packshot = jpeg(1200, 1200);
  mockFetch(packshot);
  const official = fakeDb({ site: "https://www.afnan.example" });
  const hit = await resolveHeroImage({ DB: official.db, TAVILY_API_KEY: "k" }, product);
  assert.equal(hit.path, "official-site");
  assert.equal(hit.imageUrl, dataUri(packshot), "bytes must be embedded verbatim");
  assert.equal(hit.sourceUrl, "https://afnan.example/p/9pm");
  assert.equal(hit.cutoutApplied, false);
  assert.equal(hit.generative, false);
  assert.ok(official.writes.some((sql) => sql.includes("INSERT INTO product_assets")), "result must be cached");

  // Too small: rejected.
  mockFetch(jpeg(600, 600));
  const small = await resolveHeroImage({ DB: fakeDb({ site: "afnan.example" }).db, TAVILY_API_KEY: "k" }, product);
  assert.equal(small.path, "raw-upload");
  assert.ok(small.attempts.some((line) => line.includes("size or shape")));

  // Cache hit: no network.
  mockFetch(packshot);
  const cachedDb = fakeDb({ cached: { image_url: "data:image/png;base64,AAAA", source_url: "https://afnan.example/p/9pm", verification_status: "approved:cutout" } });
  const cached = await resolveHeroImage({ DB: cachedDb.db, TAVILY_API_KEY: "k" }, product);
  assert.equal(cached.path, "cached-packshot");
  assert.equal(cached.cutoutApplied, true);
  assert.equal(fetched.length, 0);

  // Open web (no brand domain) needs a vision pass.
  mockFetch(packshot);
  const noVision = await resolveHeroImage({ DB: fakeDb().db, TAVILY_API_KEY: "k" }, product);
  assert.equal(noVision.path, "raw-upload", "tier b without a vision verdict must be rejected");
  const accepted = await resolveHeroImage(
    { DB: fakeDb().db, TAVILY_API_KEY: "k", AI: aiSaying({ same_product: true, hand_or_person: false, watermark: false }) },
    product,
  );
  assert.equal(accepted.path, "web-search");
  assert.equal(accepted.imageUrl, dataUri(packshot));
  const withHand = await resolveHeroImage(
    { DB: fakeDb().db, TAVILY_API_KEY: "k", AI: aiSaying({ same_product: true, hand_or_person: true, watermark: false }) },
    product,
  );
  assert.equal(withHand.path, "raw-upload");
  const marked = await resolveHeroImage(
    { DB: fakeDb().db, TAVILY_API_KEY: "k", AI: aiSaying({ same_product: true, hand_or_person: false, watermark: true }) },
    product,
  );
  assert.equal(marked.path, "raw-upload");

  // run.ts wiring keeps the authentic cutout local and generates a background plate.
  const run = readFileSync("functions/api/db/campaigns/run.ts", "utf8");
  assert.ok(run.includes("resolveHeroImage("));
  assert.ok(run.includes("composeAdCreative("));
  assert.ok(run.includes("loadCachedCutout("));
  assert.ok(!run.includes("compositeProductScene("));
  assert.ok(!run.includes("removePackshotBackgroundServer"), "run.ts must not call the cutout directly");
  assert.ok(run.includes("heroPath") && run.includes("hero_path") && run.includes("hero_source_url"));

  globalThis.fetch = realFetch;
  console.log("hero resolver tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
