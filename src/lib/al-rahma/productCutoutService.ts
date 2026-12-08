import { adminWriteHeaders } from "./admin-key";

const CUTOUT_CACHE_PATH = "/api/assets/cutout-cache";
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_CUTOUT_BYTES = 8 * 1024 * 1024;
const FALLBACK_COLOR = "#374151";

export interface ProductCutoutResult {
  cutoutBlob: Blob;
  cutoutDataUrl: string;
  sourceHash: string;
  dominantColors: string[];
  cacheHit: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function hexFromRgb(red: number, green: number, blue: number): string {
  return `#${[red, green, blue]
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export function dominantColorsFromRgba(
  pixels: Uint8ClampedArray,
): string[] {
  const buckets = new Map<number, { red: number; green: number; blue: number; count: number }>();
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 0;
    if (alpha < 64) continue;

    const red = pixels[index] ?? 0;
    const green = pixels[index + 1] ?? 0;
    const blue = pixels[index + 2] ?? 0;
    const key = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
    const bucket = buckets.get(key) ?? { red: 0, green: 0, blue: 0, count: 0 };
    bucket.red += red * alpha;
    bucket.green += green * alpha;
    bucket.blue += blue * alpha;
    bucket.count += alpha;
    buckets.set(key, bucket);
  }

  const colors = [...buckets.entries()]
    .sort(([leftKey, left], [rightKey, right]) => right.count - left.count || leftKey - rightKey)
    .slice(0, 3)
    .map(([, bucket]) =>
      hexFromRgb(
        bucket.red / bucket.count,
        bucket.green / bucket.count,
        bucket.blue / bucket.count,
      ),
    );

  while (colors.length < 3) colors.push(colors.at(-1) ?? FALLBACK_COLOR);
  return colors;
}

async function sourceImageBlob(sourceImageUrl: string): Promise<Blob> {
  const source = sourceImageUrl.trim();
  if (!source) throw new Error("Product image URL is missing.");

  let response: Response;
  if (source.startsWith("data:image/")) {
    response = await fetch(source);
  } else {
    const url = new URL(source, window.location.origin);
    const sameOrigin = url.origin === window.location.origin;
    const requestUrl = sameOrigin
      ? url.toString()
      : `/api/proxy-image?url=${encodeURIComponent(url.toString())}`;
    response = await fetch(requestUrl, {
      headers: adminWriteHeaders({ Accept: "image/png,image/jpeg,image/webp" }),
      cache: "no-store",
    });
  }

  if (!response.ok) {
    throw new Error(`Unable to load the product photo (${response.status}).`);
  }
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp", "image/avif"].includes(contentType)) {
    throw new Error("The product photo is not a supported image type.");
  }
  const blob = await response.blob();
  if (blob.size === 0 || blob.size > MAX_SOURCE_BYTES) {
    throw new Error("The product photo must be smaller than 8 MB.");
  }
  return blob;
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function trimmedPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Unable to read the product cutout pixels.");
    context.drawImage(bitmap, 0, 0);

    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    let left = canvas.width;
    let top = canvas.height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if ((image.data[(y * canvas.width + x) * 4 + 3] ?? 0) <= 8) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left || bottom < top) {
      throw new Error("Background removal returned an empty product cutout.");
    }

    const padding = 2;
    const cropLeft = Math.max(0, left - padding);
    const cropTop = Math.max(0, top - padding);
    const cropWidth = Math.min(canvas.width - cropLeft, right - left + 1 + padding * 2);
    const cropHeight = Math.min(canvas.height - cropTop, bottom - top + 1 + padding * 2);
    const cropped = document.createElement("canvas");
    cropped.width = cropWidth;
    cropped.height = cropHeight;
    const croppedContext = cropped.getContext("2d", { willReadFrequently: true });
    if (!croppedContext) throw new Error("Unable to trim the product cutout.");
    croppedContext.drawImage(
      canvas,
      cropLeft,
      cropTop,
      cropWidth,
      cropHeight,
      0,
      0,
      cropWidth,
      cropHeight,
    );

    const output = await new Promise<Blob>((resolve, reject) => {
      cropped.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Unable to encode the transparent product cutout."));
      }, "image/png");
    });
    if (output.size === 0 || output.size > MAX_CUTOUT_BYTES) {
      throw new Error("The transparent product cutout exceeds the 8 MB cache limit.");
    }
    return output;
  } finally {
    bitmap.close();
  }
}

async function extractDominantColors(blob: Blob): Promise<string[]> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 96 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Unable to extract product colors.");
    context.drawImage(bitmap, 0, 0, width, height);
    return dominantColorsFromRgba(context.getImageData(0, 0, width, height).data);
  } finally {
    bitmap.close();
  }
}

async function readCachedCutout(sourceHash: string): Promise<ProductCutoutResult | null> {
  const response = await fetch(`${CUTOUT_CACHE_PATH}?hash=${sourceHash}`, {
    headers: adminWriteHeaders({ Accept: "image/png" }),
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Unable to read the product cutout cache (${response.status}).`);
  }
  const colorsHeader = response.headers.get("x-dominant-colors");
  let dominantColors: unknown;
  try {
    dominantColors = colorsHeader ? JSON.parse(colorsHeader) : null;
  } catch {
    throw new Error("The cached product color metadata is invalid.");
  }
  if (
    !Array.isArray(dominantColors) ||
    dominantColors.length !== 3 ||
    dominantColors.some((color) => typeof color !== "string" || !/^#[0-9A-F]{6}$/i.test(color))
  ) {
    throw new Error("The cached product color metadata is invalid.");
  }

  const cutoutBlob = await response.blob();
  if (cutoutBlob.size === 0 || cutoutBlob.size > MAX_CUTOUT_BYTES) {
    throw new Error("The cached product cutout is invalid.");
  }
  return {
    cutoutBlob,
    cutoutDataUrl: `data:image/png;base64,${bytesToBase64(new Uint8Array(await cutoutBlob.arrayBuffer()))}`,
    sourceHash,
    dominantColors,
    cacheHit: true,
  };
}

export async function prepareProductCutout(
  sourceImageUrl: string,
): Promise<ProductCutoutResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Product background removal requires a browser.");
  }
  const sourceBlob = await sourceImageBlob(sourceImageUrl);
  const sourceHash = await sha256Hex(sourceBlob);
  const cached = await readCachedCutout(sourceHash);
  if (cached) return cached;

  const { removeBackground } = await import("@imgly/background-removal");
  const processed = await removeBackground(sourceBlob, {
    model: "isnet_fp16",
    output: { format: "image/png", quality: 1 },
  });
  const cutoutBlob = await trimmedPng(processed);
  const dominantColors = await extractDominantColors(cutoutBlob);
  const putResponse = await fetch(`${CUTOUT_CACHE_PATH}?hash=${sourceHash}`, {
    method: "PUT",
    headers: adminWriteHeaders({
      "Content-Type": "image/png",
      "X-Dominant-Colors": JSON.stringify(dominantColors),
    }),
    body: cutoutBlob,
    cache: "no-store",
  });
  if (!putResponse.ok) {
    const body = (await putResponse.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Unable to cache the product cutout (${putResponse.status}).`);
  }

  return {
    cutoutBlob,
    cutoutDataUrl: `data:image/png;base64,${bytesToBase64(new Uint8Array(await cutoutBlob.arrayBuffer()))}`,
    sourceHash,
    dominantColors,
    cacheHit: false,
  };
}
