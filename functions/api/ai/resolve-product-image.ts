import { removePackshotBackgroundServer, validateRemoteImageUrl, type RemoveBgEnv } from "./remove-bg";

/**
 * Hero image for one product. The product pixels are never generated, redrawn,
 * recoloured or retouched. The only pixel operation allowed is the existing
 * BRIA matte (background removal). Every path is recorded in `path` and every
 * rejected step in `attempts`. This function never throws.
 */

export type HeroPath = "cached-packshot" | "official-site" | "web-search" | "bria-cutout" | "raw-upload";

export interface HeroEnv extends RemoveBgEnv {
  DB?: D1Database;
  GEMINI_API_KEY?: string;
  TAVILY_API_KEY?: string;
  /** "off" skips the search and uses the previous behaviour (BRIA cutout or raw upload). */
  HERO_RESOLVE?: string;
}

export interface HeroProduct {
  id: string;
  name_arabic: string;
  name_english?: string | null;
  brand_arabic?: string | null;
  /** The uploaded photo: data URI or http(s) URL. */
  image_url: string;
}

export interface HeroResult {
  imageUrl: string;
  path: HeroPath;
  cutoutApplied: boolean;
  sourceUrl: string | null;
  generative: false;
  attempts: string[];
}

const TOTAL_MS = 18_000;
const STEP_MS = 6_000;
const MAX_SUBREQUESTS = 8;
const MAX_CANDIDATES = 6;
const MAX_VISION_CALLS = 2;
const MIN_BYTES = 8_000;
const MAX_BYTES = 8 * 1024 * 1024;
const MIN_SHORT_SIDE = 800;
const MAX_DATA_URI_CHARS = 600_000;
const VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

const SKIP_WORDS = /(logo|icon|sprite|favicon|banner|placeholder|avatar)/i;
const SKIP_TOKENS = /(^|[^a-z])(svg|gif|ico)([^a-z]|$)/i;

interface Loaded {
  bytes: Uint8Array;
  mime: string;
}

function makeBudget(attempts: string[]) {
  const started = Date.now();
  let used = 0;
  const left = () => TOTAL_MS - (Date.now() - started);
  async function step<T>(label: string, run: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    if (used >= MAX_SUBREQUESTS) {
      attempts.push(`${label}: subrequest budget spent`);
      return null;
    }
    if (left() < 1_000) {
      attempts.push(`${label}: time budget spent`);
      return null;
    }
    used += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(STEP_MS, left()));
    try {
      return await Promise.race([
        run(controller.signal),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(new Error("timed out")));
        }),
      ]);
    } catch (error) {
      attempts.push(`${label}: ${error instanceof Error ? error.message : "failed"}`.slice(0, 160));
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return { step, left };
}

type Budget = ReturnType<typeof makeBudget>;

function sniffMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57) return "image/webp";
  return null;
}

/** Pixel size read from the file header (PNG, JPEG, WebP). Null when unreadable. */
export function readImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const mime = sniffMime(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === "image/png" && bytes.length > 24) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
      }
      i += 2 + view.getUint16(i + 2);
    }
    return null;
  }
  if (mime === "image/webp" && bytes.length > 30) {
    const kind = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (kind === "VP8 ") {
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    }
    if (kind === "VP8L") {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8X") {
      return {
        width: (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1,
        height: (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1,
      };
    }
  }
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function hostOf(site: string | null | undefined): string | null {
  const raw = (site ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.hostname.replace(/^www\./i, "").toLowerCase() || null;
  } catch {
    return null;
  }
}

function onDomain(url: string, domain: string): boolean {
  const host = hostOf(url);
  return Boolean(host && (host === domain || host.endsWith(`.${domain}`)));
}

async function getBytes(budget: Budget, url: string, referer?: string): Promise<Loaded | null> {
  const checked = validateRemoteImageUrl(url);
  if (!checked.ok) return null;
  const result = await budget.step(`fetch ${url.slice(0, 80)}`, async (signal) => {
    const response = await fetch(checked.url.toString(), {
      signal,
      headers: { Accept: "image/jpeg,image/png,image/webp;q=0.9", ...(referer ? { Referer: referer } : {}) },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (Number(response.headers.get("content-length") ?? "0") > MAX_BYTES) throw new Error("too large");
    return new Uint8Array(await response.arrayBuffer());
  });
  if (!result || result.length < MIN_BYTES || result.length > MAX_BYTES) return null;
  const mime = sniffMime(result);
  return mime ? { bytes: result, mime } : null;
}

function decodeDataUri(uri: string): Loaded | null {
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(uri.trim());
  if (!match) return null;
  const bytes = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
  const mime = sniffMime(bytes);
  return mime ? { bytes, mime } : null;
}

interface Names {
  brandEn: string;
  brandAr: string;
  productEn: string;
  productAr: string;
  site: string | null;
  tenant: string | null;
}

async function readNames(env: HeroEnv, product: HeroProduct): Promise<Names> {
  const names: Names = {
    brandEn: "",
    brandAr: (product.brand_arabic ?? "").trim(),
    productEn: (product.name_english ?? "").trim(),
    productAr: (product.name_arabic ?? "").trim(),
    site: null,
    tenant: null,
  };
  try {
    const row = await env.DB?.prepare(
      `SELECT p.name_arabic AS p_ar, p.name_english AS p_en, b.name_arabic AS b_ar,
              b.name_english AS b_en, b.official_website AS site, p.tenant_key_id AS tenant
       FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.id = ? LIMIT 1`,
    )
      .bind(product.id)
      .first<{ p_ar: string | null; p_en: string | null; b_ar: string | null; b_en: string | null; site: string | null; tenant: string | null }>();
    if (row) {
      names.brandEn = (row.b_en ?? "").trim();
      names.brandAr = (row.b_ar ?? names.brandAr).trim();
      names.productEn = (row.p_en ?? names.productEn).trim();
      names.productAr = (row.p_ar ?? names.productAr).trim();
      names.site = row.site?.trim() || null;
      names.tenant = row.tenant ?? null;
    }
  } catch {
    // Missing table or column: keep the names from the product object.
  }
  return names;
}

function fingerprint(uploadUrl: string): string {
  return `u:${uploadUrl.length}:${uploadUrl.slice(-48)}`;
}

async function readCache(env: HeroEnv, productId: string, key: string) {
  try {
    const row = await env.DB?.prepare(
      `SELECT image_url, source_url, verification_status FROM product_assets
       WHERE product_id = ? AND image_type = 'packshot_resolved' AND storage_key = ?
         AND image_url IS NOT NULL AND TRIM(image_url) != ''
       ORDER BY retrieved_at DESC LIMIT 1`,
    )
      .bind(productId, key)
      .first<{ image_url: string; source_url: string | null; verification_status: string | null }>();
    return row ?? null;
  } catch {
    return null;
  }
}

async function writeCache(env: HeroEnv, product: HeroProduct, names: Names, key: string, result: HeroResult) {
  try {
    if (!env.DB) return;
    await env.DB.prepare("DELETE FROM product_assets WHERE product_id = ? AND image_type = 'packshot_resolved'")
      .bind(product.id)
      .run();
    await env.DB.prepare(
      `INSERT INTO product_assets
         (id, product_id, image_url, source_url, storage_key, image_type, verification_status, is_primary, retrieved_at, tenant_key_id)
       VALUES (?, ?, ?, ?, ?, 'packshot_resolved', ?, 0, ?, ?)`,
    )
      .bind(
        `pa_hero_${product.id}_${Date.now()}`,
        product.id,
        result.imageUrl,
        result.sourceUrl,
        key,
        result.cutoutApplied ? "approved:cutout" : "approved:opaque",
        Date.now(),
        names.tenant,
      )
      .run();
  } catch {
    // A missing table or column must never break generation.
  }
}

interface Candidate {
  imageUrl: string;
  pageUrl: string;
}

async function pageImages(budget: Budget, pageUrl: string): Promise<string[]> {
  const html = await budget.step(`page ${pageUrl.slice(0, 80)}`, async (signal) => {
    const response = await fetch(pageUrl, { signal, headers: { Accept: "text/html" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.text()).slice(0, 400_000);
  });
  if (!html) return [];
  const urls: string[] = [];
  const pattern = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']|<img[^>]+(?:data-src|src)=["']([^"']+)["']/gi;
  for (const match of html.matchAll(pattern)) {
    try {
      urls.push(new URL((match[1] ?? match[2] ?? "").replace(/&amp;/g, "&"), pageUrl).toString());
    } catch {
      // ignore malformed URL
    }
  }
  return urls;
}

async function findCandidates(
  env: HeroEnv,
  budget: Budget,
  attempts: string[],
  query: string,
  domain: string | null,
): Promise<Candidate[]> {
  const found: Candidate[] = [];
  const seen = new Set<string>();
  const add = (imageUrl: string, pageUrl: string) => {
    const path = imageUrl.split("?")[0];
    if (!/^https?:\/\//i.test(imageUrl) || seen.has(imageUrl) || SKIP_WORDS.test(path) || SKIP_TOKENS.test(path)) return;
    seen.add(imageUrl);
    found.push({ imageUrl, pageUrl });
  };

  let pages: string[] = [];
  const key = env.TAVILY_API_KEY?.trim();
  if (key) {
    const payload = await budget.step("tavily", async (signal) => {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: key,
          query,
          search_depth: "basic",
          include_images: true,
          include_answer: false,
          max_results: 5,
          ...(domain ? { include_domains: [domain] } : {}),
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as { results?: { url?: string }[]; images?: (string | { url?: string })[] };
    });
    pages = (payload?.results ?? []).map((r) => r.url ?? "").filter(Boolean);
    for (const image of payload?.images ?? []) add(typeof image === "string" ? image : image.url ?? "", pages[0] ?? "");
  } else {
    const html = await budget.step("duckduckgo", async (signal) => {
      const q = domain ? `site:${domain} ${query}` : query;
      const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
        signal,
        headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    });
    for (const match of (html ?? "").matchAll(/uddg=([^"&]+)/g)) {
      try {
        pages.push(decodeURIComponent(match[1]));
      } catch {
        // ignore malformed link
      }
    }
  }
  if (domain) pages = pages.filter((page) => onDomain(page, domain));
  if (found.length < MAX_CANDIDATES && pages[0]) {
    for (const image of await pageImages(budget, pages[0])) add(image, pages[0]);
  }
  attempts.push(`${domain ? "official-site" : "web-search"}: ${found.length} candidates from ${pages.length} pages`);
  return found.slice(0, MAX_CANDIDATES * 2);
}

/** True only when the vision model says this is the same single product with no hand, person or watermark. */
async function visionAccepts(env: HeroEnv, budget: Budget, attempts: string[], image: Loaded, names: Names): Promise<boolean> {
  const expected = [names.brandEn, names.brandAr, names.productEn, names.productAr].filter(Boolean).join(" / ");
  const prompt = [
    `Expected product: ${expected}.`,
    "Reply with JSON only: {\"same_product\":false,\"hand_or_person\":false,\"watermark\":false}",
    "same_product: true only if the photo shows one product pack whose printed label matches the expected brand and name.",
    "hand_or_person: true if a hand, body part or person is visible.",
    "watermark: true if text, a logo stamp or a watermark is drawn over the photo.",
  ].join("\n");
  const parse = (text: string): boolean | null => {
    const json = /\{[\s\S]*\}/.exec(text)?.[0];
    if (!json) return null;
    try {
      const verdict = JSON.parse(json) as { same_product?: unknown; hand_or_person?: unknown; watermark?: unknown };
      return verdict.same_product === true && verdict.hand_or_person !== true && verdict.watermark !== true;
    } catch {
      return null;
    }
  };
  const key = env.GEMINI_API_KEY?.trim();
  if (key) {
    const text = await budget.step("vision gemini", async (signal) => {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODELS[0]}:generateContent`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: image.mime, data: toBase64(image.bytes) } }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 200, responseMimeType: "application/json" },
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? "";
    });
    const verdict = text ? parse(text) : null;
    if (verdict !== null) return verdict;
  }
  if (env.AI && typeof env.AI.run === "function") {
    const ai = env.AI;
    const text = await budget.step("vision workers-ai", async () => {
      const result = (await ai.run(VISION_MODEL, { prompt, image: [...image.bytes], max_tokens: 200 })) as { response?: unknown } | string;
      return typeof result === "string" ? result : typeof result?.response === "string" ? result.response : "";
    });
    const verdict = text ? parse(text) : null;
    if (verdict !== null) return verdict;
  }
  attempts.push("vision: no verdict, candidate rejected");
  return false;
}

/** Byte-exact output: BRIA matte when it works, otherwise the validated bytes unchanged. */
async function embed(env: HeroEnv, budget: Budget, image: Loaded): Promise<{ url: string; cutout: boolean } | null> {
  const verbatim = `data:${image.mime};base64,${toBase64(image.bytes)}`;
  if (budget.left() > STEP_MS) {
    try {
      const matte = await Promise.race([
        removePackshotBackgroundServer(env, verbatim),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), STEP_MS)),
      ]);
      if (matte && matte !== verbatim && matte.length <= MAX_DATA_URI_CHARS) return { url: matte, cutout: true };
    } catch {
      // fall through to the unchanged bytes
    }
  }
  return verbatim.length <= MAX_DATA_URI_CHARS ? { url: verbatim, cutout: false } : null;
}

async function uploadPath(env: HeroEnv, product: HeroProduct, attempts: string[]): Promise<HeroResult> {
  let cutout: string | null = null;
  try {
    cutout = await removePackshotBackgroundServer(env, product.image_url);
    if (!cutout) attempts.push("bria-cutout: no image returned");
  } catch (error) {
    attempts.push(`bria-cutout: ${error instanceof Error ? error.message : "failed"}`.slice(0, 160));
    console.error("Server-side packshot cutout failed, using original image.", error);
  }
  return {
    imageUrl: cutout ?? product.image_url,
    path: cutout ? "bria-cutout" : "raw-upload",
    cutoutApplied: Boolean(cutout),
    sourceUrl: null,
    generative: false,
    attempts,
  };
}

export async function resolveHeroImage(env: HeroEnv, product: HeroProduct): Promise<HeroResult> {
  const attempts: string[] = [];
  try {
    if (env.HERO_RESOLVE === "off") {
      attempts.push("resolver: switched off, using the uploaded photo");
      return await uploadPath(env, product, attempts);
    }
    const budget = makeBudget(attempts);
    const names = await readNames(env, product);
    const key = fingerprint(product.image_url);
    if (product.image_url.startsWith("data:")) {
      const photo = decodeDataUri(product.image_url);
      if (!photo || photo.bytes.length < MIN_BYTES) {
        attempts.push("upload: too small to be a product photo, search skipped");
        return await uploadPath(env, product, attempts);
      }
    }

    const cached = await readCache(env, product.id, key);
    if (cached) {
      return {
        imageUrl: cached.image_url,
        path: "cached-packshot",
        cutoutApplied: cached.verification_status === "approved:cutout",
        sourceUrl: cached.source_url,
        generative: false,
        attempts: ["cache: approved packshot reused"],
      };
    }

    const query = [names.brandEn, names.productEn, names.brandAr, names.productAr, "perfume"].filter(Boolean).join(" ");
    const domain = hostOf(names.site);
    const tiers: { path: HeroPath; domain: string | null; vision: boolean }[] = [];
    if (domain) tiers.push({ path: "official-site", domain, vision: false });
    tiers.push({ path: "web-search", domain: null, vision: true });

    let considered = 0;
    let visionCalls = 0;
    for (const tier of tiers) {
      if (!names.productEn && !names.productAr) break;
      const candidates = await findCandidates(env, budget, attempts, query, tier.domain);
      for (const candidate of candidates) {
        if (considered >= MAX_CANDIDATES) break;
        considered += 1;
        const image = await getBytes(budget, candidate.imageUrl, candidate.pageUrl || undefined);
        if (!image) {
          attempts.push(`${tier.path}: ${candidate.imageUrl.slice(0, 80)} not loadable`);
          continue;
        }
        const size = readImageSize(image.bytes);
        if (!size || Math.min(size.width, size.height) < MIN_SHORT_SIDE || size.width / size.height < 0.3 || size.width / size.height > 3) {
          attempts.push(`${tier.path}: ${candidate.imageUrl.slice(0, 80)} rejected on size or shape`);
          continue;
        }
        if (tier.vision) {
          if (visionCalls >= MAX_VISION_CALLS) {
            attempts.push(`${tier.path}: vision call limit reached`);
            break;
          }
          visionCalls += 1;
          if (!(await visionAccepts(env, budget, attempts, image, names))) {
            attempts.push(`${tier.path}: ${candidate.imageUrl.slice(0, 80)} failed the vision check`);
            continue;
          }
        }
        const out = await embed(env, budget, image);
        if (!out) {
          attempts.push(`${tier.path}: ${candidate.imageUrl.slice(0, 80)} too large to embed`);
          continue;
        }
        const result: HeroResult = {
          imageUrl: out.url,
          path: tier.path,
          cutoutApplied: out.cutout,
          sourceUrl: candidate.pageUrl || candidate.imageUrl,
          generative: false,
          attempts: attempts.slice(0, 20),
        };
        await writeCache(env, product, names, key, result);
        return result;
      }
    }
    attempts.push("no official or web image accepted, using the uploaded photo");
    return await uploadPath(env, product, attempts.slice(0, 20));
  } catch (error) {
    attempts.push(`resolver error: ${error instanceof Error ? error.message : "unknown"}`.slice(0, 160));
    return {
      imageUrl: product.image_url,
      path: "raw-upload",
      cutoutApplied: false,
      sourceUrl: null,
      generative: false,
      attempts,
    };
  }
}
