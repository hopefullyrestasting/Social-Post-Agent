/**
 * Lightweight client-side export helpers for WhatsApp Status creatives.
 *
 * SVGs may reference external packshot URLs and AI scene backgrounds; to render
 * them on a canvas without tainting we inline remote images as data URLs
 * (routed through the same-origin proxy when needed), then rasterize at exact
 * 1080x1920 dimensions.
 *
 * Packshot images (marked data-packshot="true") get a lightweight pure-canvas
 * alpha/white-background cleanup + alpha bounding-box trim for crisp export.
 * No external AI model downloads run in the browser.
 */

export interface ExportCreative {
  id: string;
  product_id: string;
  product_name_arabic?: string | null;
  variant_number?: number | null;
  variant?: string;
  /** Rendered SVG markup (preferred). */
  svg?: string | null;
  /** data:image/svg+xml URI (fallback). */
  image_url?: string | null;
}

export interface ExportResult {
  completed: number;
  failed: number;
  total: number;
}

export interface ZipExportOptions {
  onProgress?: (result: ExportResult) => void;
}

const WIDTH = 1080;
const HEIGHT = 1920;

function decodeSvgFromDataUri(uri: string): string | null {
  if (!uri.startsWith("data:image/svg+xml")) return null;
  const comma = uri.indexOf(",");
  if (comma === -1) return null;
  const meta = uri.slice(0, comma);
  const data = uri.slice(comma + 1);
  try {
    if (/;base64/i.test(meta)) {
      return atob(data);
    }
    return decodeURIComponent(data);
  } catch {
    return null;
  }
}

export function getCreativeSvg(creative: ExportCreative): string | null {
  if (creative.svg && creative.svg.trim().startsWith("<svg")) {
    return creative.svg;
  }
  if (creative.image_url) {
    return decodeSvgFromDataUri(creative.image_url);
  }
  return null;
}

function toProxyUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;

  if (typeof window !== "undefined") {
    try {
      const resolved = new URL(url, window.location.href);
      if (resolved.origin === window.location.origin) {
        return resolved.toString();
      }
    } catch {
      // fall through to proxy
    }
  }

  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("تعذر تحميل صورة الإعلان للرسم."));
    img.src = src;
  });
}

function trimAlphaBoundingBox(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || w === 0 || h === 0) return canvas;
  const imageData = ctx.getImageData(0, 0, w, h);
  const { data } = imageData;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 15) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return canvas;
  const padding = 4;
  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(w - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(h - cropY, maxY - minY + 1 + padding * 2);
  if (cropW <= 0 || cropH <= 0 || (cropW === w && cropH === h)) return canvas;

  const trimmed = document.createElement("canvas");
  trimmed.width = cropW;
  trimmed.height = cropH;
  const tctx = trimmed.getContext("2d");
  if (!tctx) return canvas;
  tctx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return trimmed;
}

// Removed aggressive client-side white flood-fill/threshold stripping.
// White bottles must never be eaten; server-side BRIA cutouts provide transparency.

/**
 * Lightweight client-side packshot handling: ONLY safe alpha-channel bounding-box
 * auto-trim (alpha > 15 + 4px padding) when transparency exists.
 * No white-color flood-fill/threshold stripping, so white bottles/caps/highlights
 * are preserved 100%. Server-side BRIA cutouts provide transparency.
 */
async function cutoutProductPackshot(dataUrl: string): Promise<string> {
  try {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return dataUrl;
    }
    const img = await loadImage(dataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return dataUrl;

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0);

    const sample = ctx.getImageData(0, 0, w, h).data;
    let hasTransparency = false;
    for (let i = 3; i < sample.length; i += 4 * 97) {
      if (sample[i] < 250) {
        hasTransparency = true;
        break;
      }
    }

    if (!hasTransparency) {
      // Preserve 100% of original pixels/colors (critical for white bottles).
      return dataUrl;
    }

    const trimmed = trimAlphaBoundingBox(canvas);
    return trimmed.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}

// Backward-compatible alias used by inlineExternalImages/fetch path
async function removeWhiteBackground(dataUrl: string): Promise<string> {
  return await cutoutProductPackshot(dataUrl);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyEmbeddedPackshotHashes(svg: string): Promise<void> {
  const tags = Array.from(svg.matchAll(/<image\b[^>]*\bdata-immutable-source=["']true["'][^>]*\/?>/gi));
  for (const [tag] of tags) {
    const source = tag.match(/\b(?:href|xlink:href)=["']([^"']+)["']/i)?.[1];
    const expected = tag.match(/\bdata-source-sha256=["']([a-f0-9]{64})["']/i)?.[1]?.toLowerCase();
    if (!source || !expected) throw new Error("Immutable product source is missing its image reference or SHA-256.");
    if (!source.startsWith("data:")) continue;
    const match = source.match(/^data:[^;,]+;base64,([A-Za-z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("Immutable product source data URI is not base64 encoded.");
    const binary = atob((match[1] ?? "").replace(/\s/g, ""));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    if ((await sha256Hex(bytes)) !== expected) {
      throw new Error("Immutable product source SHA-256 verification failed.");
    }
  }
}

async function fetchAsDataUrl(
  url: string,
  cleanPackshot = false,
  expectedSha256?: string,
): Promise<string | null> {
  const candidates = /^https?:\/\//i.test(url)
    ? [toProxyUrl(url), url]
    : [url];
  const uniqueCandidates = Array.from(new Set(candidates));

  for (const candidate of uniqueCandidates) {
    try {
      const response = await fetch(candidate, {
        mode: "cors",
        credentials: "omit",
      });
      if (!response.ok) continue;
      const blob = await response.blob();
      if (expectedSha256) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if ((await sha256Hex(bytes)) !== expectedSha256.toLowerCase()) {
          throw new Error("Immutable product source SHA-256 verification failed.");
        }
      }
      let dataUrl = await blobToDataUrl(blob);
      if (cleanPackshot) {
        dataUrl = await removeWhiteBackground(dataUrl);
      }
      return dataUrl;
    } catch (error) {
      if (error instanceof Error && error.message.includes("SHA-256 verification failed")) {
        throw error;
      }
      // try next candidate (proxy first, then direct as fallback)
    }
  }

  return null;
}

async function inlineExternalImages(svg: string): Promise<string> {
  // Replace href/xlink:href on <image> elements pointing to http(s) URLs.
  const pattern =
    /<image\b[^>]*?\b(?:href|xlink:href)=["'](https?:\/\/[^"']+)["'][^>]*\/?>/gi;
  const matches = Array.from(svg.matchAll(pattern));
  if (matches.length === 0) return svg;

  const tasks = matches.map((m) => {
    const tag = m[0];
    const url = m[1];
    const isPackshot = /data-packshot=["']true["']/.test(tag) || /id=["']packshot["']/.test(tag);
    const immutable = /data-immutable-source=["']true["']/i.test(tag);
    const expectedSha256 = tag.match(/\bdata-source-sha256=["']([a-f0-9]{64})["']/i)?.[1];
    if (immutable && !expectedSha256) {
      throw new Error("Immutable product source is missing its SHA-256.");
    }
    return { tag, url, isPackshot, immutable, expectedSha256 };
  });

  const uniqueKeys = new Map<string, { url: string; isPackshot: boolean; immutable: boolean; expectedSha256?: string }>();
  for (const t of tasks) {
    const key = `${t.isPackshot ? "p" : "s"}::${t.url}::${t.expectedSha256 ?? ""}`;
    if (!uniqueKeys.has(key)) uniqueKeys.set(key, t);
  }

  const replacements = new Map<string, string>();
  await Promise.all(
    Array.from(uniqueKeys.entries()).map(async ([key, info]) => {
      const dataUrl = await fetchAsDataUrl(
        info.url,
        info.isPackshot && !info.immutable,
        info.immutable ? info.expectedSha256 : undefined,
      );
      if (dataUrl) replacements.set(key, dataUrl);
    }),
  );

  let result = svg;
  for (const [key, dataUrl] of replacements.entries()) {
    const [, ...rest] = key.split("::");
    const url = rest.join("::");
    if (url) {
      result = result.split(url).join(dataUrl);
    }
  }
  return result;
}

interface PackshotGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  href: string;
  multiply: boolean;
  reflectFrom: number;
  reflectTo: number;
}

function parsePackshotTag(tag: string): PackshotGeometry | null {
  const hrefMatch = tag.match(/(?:href|xlink:href)=["']([^"']+)["']/i);
  const xMatch = tag.match(/\bx=["']([^"']+)["']/i);
  const yMatch = tag.match(/\by=["']([^"']+)["']/i);
  const wMatch = tag.match(/\bwidth=["']([^"']+)["']/i);
  const hMatch = tag.match(/\bheight=["']([^"']+)["']/i);
  if (!hrefMatch || !xMatch || !yMatch || !wMatch || !hMatch) return null;
  const fromMatch = tag.match(/data-reflect-from=["']([^"']+)["']/i);
  const toMatch = tag.match(/data-reflect-to=["']([^"']+)["']/i);
  return {
    x: Number(xMatch[1]),
    y: Number(yMatch[1]),
    w: Number(wMatch[1]),
    h: Number(hMatch[1]),
    href: hrefMatch[1],
    multiply:
      /data-blend=["']multiply["']/i.test(tag) ||
      /mix-blend-mode\s*:\s*multiply/i.test(tag),
    reflectFrom: fromMatch ? Number(fromMatch[1]) : 1240,
    reflectTo: toMatch ? Number(toMatch[1]) : 1510,
  };
}

/** Contain-fit rect matching SVG `preserveAspectRatio="xMidYMid meet"`. */
function containRect(
  img: HTMLImageElement,
  box: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH || !box.w || !box.h) return box;
  const imageRatio = naturalW / naturalH;
  const boxRatio = box.w / box.h;
  let drawW = box.w;
  let drawH = box.h;
  if (imageRatio > boxRatio) {
    drawH = box.w / imageRatio;
  } else {
    drawW = box.h * imageRatio;
  }
  return {
    x: box.x + (box.w - drawW) / 2,
    y: box.y + (box.h - drawH) / 2,
    w: drawW,
    h: drawH,
  };
}

/**
 * Draw the clipped mirror reflection (flipped about `reflectFrom`, faded to
 * transparent, softly blurred) into the destination context at full canvas size.
 */
async function drawPackshotReflection(
  ctx: CanvasRenderingContext2D,
  reflection: PackshotGeometry,
  width: number,
  height: number,
): Promise<void> {
  const img = await loadImage(reflection.href);
  const rect = containRect(img, reflection);

  const offscreen = document.createElement("canvas");
  offscreen.width = width;
  offscreen.height = height;
  const off = offscreen.getContext("2d");
  if (!off) return;

  off.save();
  off.translate(0, reflection.reflectFrom * 2);
  off.scale(1, -1);
  off.filter = "blur(2.5px)";
  off.drawImage(img, rect.x, rect.y, rect.w, rect.h);
  off.restore();

  // Vertical alpha fade 0.34 -> 0.12 -> 0, clipped to the reflection band.
  const band = Math.max(1, reflection.reflectTo - reflection.reflectFrom);
  const fade = off.createLinearGradient(0, reflection.reflectFrom, 0, reflection.reflectTo);
  fade.addColorStop(0, "rgba(255,255,255,0.34)");
  fade.addColorStop(0.55, "rgba(255,255,255,0.12)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  off.save();
  off.globalCompositeOperation = "destination-in";
  off.fillStyle = fade;
  off.fillRect(0, reflection.reflectFrom, width, band);
  off.restore();

  ctx.save();
  if (reflection.multiply) {
    ctx.globalCompositeOperation = "multiply";
  }
  ctx.drawImage(offscreen, 0, 0, width, height);
  ctx.restore();
}

export async function svgToPngBlob(
  svgMarkup: string,
  width = WIDTH,
  height = HEIGHT,
): Promise<Blob> {
  await verifyEmbeddedPackshotHashes(svgMarkup);
  const inlined = await inlineExternalImages(svgMarkup);

  const imageTags = Array.from(inlined.matchAll(/<image\b[^>]*\/?>/gi)).map(
    (match) => match[0],
  );
  const mainTag = imageTags.find(
    (tag) =>
      /data-packshot=["']true["']/i.test(tag) &&
      !/data-reflection=["']true["']/i.test(tag),
  );
  const reflectionTag = imageTags.find((tag) =>
    /data-reflection=["']true["']/i.test(tag),
  );

  const mainPackshot = mainTag ? parsePackshotTag(mainTag) : null;
  const reflection = reflectionTag ? parsePackshotTag(reflectionTag) : null;

  let svgForBase = inlined;
  // Remove the reflection image from the base raster (redrawn with a canvas
  // alpha-fade) and the main packshot when it needs multiply compositing.
  svgForBase = svgForBase.replace(
    /<image\b[^>]*data-reflection=["']true["'][^>]*\/?>/gi,
    "",
  );
  if (mainPackshot?.multiply) {
    svgForBase = svgForBase.replace(
      /<image\b[^>]*data-packshot=["']true["'][^>]*\/?>/gi,
      "",
    );
  }

  const svgBlob = new Blob([svgForBase], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("تعذر تحميل صورة الإعلان للرسم."));
      img.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("تعذر إنشاء لوحة الرسم.");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);

    if (mainPackshot?.multiply) {
      try {
        const packImg = await loadImage(mainPackshot.href);
        const rect = containRect(packImg, mainPackshot);
        ctx.save();
        ctx.globalCompositeOperation = "multiply";
        ctx.drawImage(packImg, rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
      } catch {
        // If the packshot fails, the inlined base raster still stands alone.
      }
    }

    if (reflection) {
      try {
        await drawPackshotReflection(ctx, reflection, width, height);
      } catch {
        // A failed reflection must never break the export.
      }
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) throw new Error("تعذر تحويل الإعلان إلى PNG.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function svgToPngDataUrl(
  svgMarkup: string,
  width = WIDTH,
  height = HEIGHT,
): Promise<string> {
  const blob = await svgToPngBlob(svgMarkup, width, height);
  return await blobToDataUrl(blob);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-").slice(0, 80);
}

export function creativeFilename(creative: ExportCreative): string {
  const name = safeName(creative.product_name_arabic || creative.product_id || "creative");
  const variant = creative.variant_number ?? creative.variant ?? "v";
  return `${name}-v${variant}-1080x1920.png`;
}

export async function downloadCreativePng(creative: ExportCreative): Promise<void> {
  const svg = getCreativeSvg(creative);
  if (!svg) throw new Error("لا يوجد SVG متاح لهذا الإعلان.");
  
  // Show loading state by setting a global flag or returning early for UI to handle
  // The actual blob conversion happens in svgToPngBlob which inlines images and rasterizes
  try {
    const blob = await svgToPngBlob(svg);
    downloadBlob(blob, creativeFilename(creative));
  } catch (err) {
    const message = err instanceof Error ? err.message : "تعذر تحويل الإعلان إلى PNG";
    throw new Error(message);
  }
}

export async function downloadCreativesZip(
  creatives: ExportCreative[],
  zipName = "al-rahma-daily-campaign.zip",
  options: ZipExportOptions = {},
): Promise<ExportResult> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  let completed = 0;
  let failed = 0;
  const total = creatives.length;
  const report = () => options.onProgress?.({ completed, failed, total });

  for (const creative of creatives) {
    const svg = getCreativeSvg(creative);
    if (!svg) {
      failed += 1;
      report();
      continue;
    }
    try {
      const blob = await svgToPngBlob(svg);
      zip.file(creativeFilename(creative), blob);
      completed += 1;
    } catch {
      failed += 1;
    }
    report();
  }

  if (completed === 0) {
    throw new Error("تعذر تصدير أي إعلان كصورة PNG.");
  }

  const archive = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  downloadBlob(archive, zipName);
  return { completed, failed, total };
}

export async function getCreativePngDataUrl(creative: ExportCreative): Promise<string | null> {
  const svg = getCreativeSvg(creative);
  if (!svg) return null;
  return await svgToPngDataUrl(svg);
}
