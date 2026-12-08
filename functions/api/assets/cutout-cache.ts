interface CutoutCacheObject {
  body: ReadableStream;
  customMetadata?: Record<string, string>;
}

interface CutoutCacheBucket {
  get(key: string): Promise<CutoutCacheObject | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView,
    options?: {
      httpMetadata?: { contentType?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<unknown>;
}

interface CutoutCacheEnv {
  DB: D1Database;
  PRODUCT_ASSETS?: CutoutCacheBucket;
  REQUIRE_ACCESS_KEY?: string;
}

const MAX_CUTOUT_BYTES = 8 * 1024 * 1024;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const COLOR_PATTERN = /^#[0-9A-F]{6}$/i;

function noStore(data: Record<string, unknown>, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0, must-revalidate" },
  });
}

async function tenantCacheScope(
  request: Request,
  env: CutoutCacheEnv,
): Promise<{ ok: true; tenantId: string | null } | { ok: false; response: Response }> {
  const { resolveTenantScope } = await import("../_tenant");
  const scope = await resolveTenantScope(request, env);
  return scope.ok
    ? { ok: true, tenantId: scope.tenantId }
    : { ok: false, response: scope.response };
}

function cacheKey(tenantId: string | null, hash: string): string {
  const tenantScope = tenantId ?? "legacy";
  return `cutouts/${tenantScope}/${hash}.png`;
}

function parseColors(value: string | null): string[] | null {
  if (!value) return null;
  try {
    const colors: unknown = JSON.parse(value);
    if (
      !Array.isArray(colors) ||
      colors.length !== 3 ||
      colors.some((color) => typeof color !== "string" || !COLOR_PATTERN.test(color))
    ) {
      return null;
    }
    return colors.map((color) => (color as string).toUpperCase());
  } catch {
    return null;
  }
}

export const onRequestGet: PagesFunction<CutoutCacheEnv> = async ({ request, env }) => {
  const scope = await tenantCacheScope(request, env);
  if (!scope.ok) return scope.response;

  const hash = new URL(request.url).searchParams.get("hash") ?? "";
  if (!HASH_PATTERN.test(hash)) return noStore({ success: false, error: "Invalid source image hash." }, 400);
  if (!env.PRODUCT_ASSETS) {
    return noStore({ success: false, error: "The product image cache is not configured." }, 503);
  }

  try {
    const object = await env.PRODUCT_ASSETS.get(cacheKey(scope.tenantId, hash));
    if (!object) return noStore({ success: false, code: "cache_miss", error: "No cached product cutout exists." }, 404);
    const colors = parseColors(object.customMetadata?.dominantColors ?? null);
    if (!colors) {
      return noStore({ success: false, error: "Cached product color metadata is invalid." }, 500);
    }
    return new Response(object.body, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "X-Dominant-Colors": JSON.stringify(colors),
      },
    });
  } catch {
    console.error("Unable to read the tenant product cutout cache.");
    return noStore({ success: false, error: "Unable to read the product cutout cache." }, 500);
  }
};

export const onRequestPut: PagesFunction<CutoutCacheEnv> = async ({ request, env }) => {
  const scope = await tenantCacheScope(request, env);
  if (!scope.ok) return scope.response;

  const hash = new URL(request.url).searchParams.get("hash") ?? "";
  if (!HASH_PATTERN.test(hash)) return noStore({ success: false, error: "Invalid source image hash." }, 400);
  if (!env.PRODUCT_ASSETS) {
    return noStore({ success: false, error: "The product image cache is not configured." }, 503);
  }
  if ((request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "image/png") {
    return noStore({ success: false, error: "Product cutouts must be PNG images." }, 415);
  }

  const colors = parseColors(request.headers.get("x-dominant-colors"));
  if (!colors) return noStore({ success: false, error: "Three valid dominant colors are required." }, 400);

  const lengthHeader = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(lengthHeader) && lengthHeader > MAX_CUTOUT_BYTES) {
    return noStore({ success: false, error: "The product cutout exceeds the 8 MB limit." }, 413);
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 24 || bytes.length > MAX_CUTOUT_BYTES) {
    return noStore({ success: false, error: "The product cutout is empty or too large." }, 413);
  }
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return noStore({ success: false, error: "The product cutout is not a valid PNG." }, 415);
  }

  const key = cacheKey(scope.tenantId, hash);
  try {
    const existing = await env.PRODUCT_ASSETS.get(key);
    if (existing) return noStore({ success: true, cacheHit: true });
    await env.PRODUCT_ASSETS.put(key, bytes, {
      httpMetadata: { contentType: "image/png" },
      customMetadata: { dominantColors: JSON.stringify(colors) },
    });
    return noStore({ success: true, cacheHit: false });
  } catch {
    console.error("Unable to write the tenant product cutout cache.");
    return noStore({ success: false, error: "Unable to save the product cutout cache." }, 500);
  }
};
