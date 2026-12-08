import {
  buildArtDirectorPrompt,
  type ArtDirectorAspectRatio,
  type ArtDirectorDirection,
  type ArtDirectorStylePreset,
} from "../../../src/lib/al-rahma/artDirectorPrompt";

export interface AdCompositorEnv {
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  };
}

export interface AdCompositorInput {
  cutoutDataUrl: string;
  productCategory: string;
  dominantColors: string[];
  aspectRatio: ArtDirectorAspectRatio;
  textDirection: ArtDirectorDirection;
  stylePreset: ArtDirectorStylePreset;
  seed: number;
}

export interface AdCompositorResult {
  image: string;
  provider: "workers-ai-flux" | "deterministic-cutout";
  model?: string;
  prompt: string;
  width: number;
  height: number;
  fallbackReason?: string;
}

const MODEL_FLUX_SCHNELL = "@cf/black-forest-labs/flux-1-schnell";
const MODEL_FLUX_KLEIN = "@cf/black-forest-labs/flux-2-klein-4b";

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function imageBytes(value: unknown, depth = 0): Promise<Uint8Array | null> {
  if (depth > 4 || value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value) && value.every((item) => typeof item === "number")) {
    return Uint8Array.from(value);
  }
  if (typeof value === "string") {
    const dataUri = /^data:image\/(?:png|jpeg|webp);base64,([\s\S]+)$/i.exec(value.trim());
    const encoded = dataUri?.[1] ?? value.trim();
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)) return null;
    try {
      return bytesFromBase64(encoded.replace(/\s+/g, ""));
    } catch {
      return null;
    }
  }
  if (isRecord(value)) {
    for (const key of ["image", "data", "output", "result"]) {
      if (key in value) {
        const found = await imageBytes(value[key], depth + 1);
        if (found) return found;
      }
    }
  }
  return null;
}

function imageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF") return "image/webp";
  throw new Error("Workers AI returned an unsupported background image.");
}

function parsePngDataUrl(value: string): { base64: string; width: number; height: number } {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(value.trim());
  if (!match) throw new Error("A transparent PNG product cutout is required.");
  const bytes = bytesFromBase64(match[1].replace(/\s+/g, ""));
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    throw new Error("The product cutout is not a valid PNG.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height || width > 8192 || height > 8192) {
    throw new Error("The product cutout dimensions are invalid.");
  }
  return { base64: match[1].replace(/\s+/g, ""), width, height };
}

async function generatePlate(
  env: AdCompositorEnv,
  model: string,
  prompt: string,
  width: number,
  height: number,
  seed: number,
): Promise<{ dataUrl: string; model: string } | null> {
  if (!env.AI || typeof env.AI.run !== "function") return null;
  try {
    const result = await env.AI.run(model, {
      prompt,
      width,
      height,
      num_steps: 4,
      seed: Math.max(0, Math.min(2_147_483_647, Math.floor(seed))),
    });
    const bytes = await imageBytes(result);
    if (!bytes?.length) return null;
    const mime = imageMime(bytes);
    return { dataUrl: `data:${mime};base64,${base64FromBytes(bytes)}`, model };
  } catch (error) {
    console.warn(`Workers AI background plate generation failed for ${model}.`, error);
    return null;
  }
}

function deterministicPlate(
  width: number,
  height: number,
  accent: string,
  direction: ArtDirectorDirection,
): string {
  const stageX = direction === "rtl" ? width * 0.3 : width * 0.7;
  const stageY = height * 0.79;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F8FAFC"/><stop offset="0.62" stop-color="#E9EEF2"/><stop offset="1" stop-color="#C8D0D5"/></linearGradient><linearGradient id="surface" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity=".22"/><stop offset="1" stop-color="#475569" stop-opacity=".32"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#wall)"/><rect x="0" y="${Math.round(height * 0.68)}" width="${width}" height="${Math.round(height * 0.32)}" fill="url(#surface)"/><ellipse cx="${stageX.toFixed(1)}" cy="${stageY.toFixed(1)}" rx="${(width * 0.18).toFixed(1)}" ry="${(height * 0.035).toFixed(1)}" fill="${accent}" fill-opacity=".12"/></svg>`;
}

function composedSvg(
  plateDataUrl: string,
  cutout: { base64: string; width: number; height: number },
  width: number,
  height: number,
  direction: ArtDirectorDirection,
): string {
  const maxWidth = width * 0.2;
  const maxHeight = height * 0.52;
  const scale = Math.min(maxWidth / cutout.width, maxHeight / cutout.height);
  const productWidth = cutout.width * scale;
  const productHeight = cutout.height * scale;
  const centerX = width * (direction === "rtl" ? 0.3 : 0.7);
  const baseY = height * 0.8;
  const x = centerX - productWidth / 2;
  const y = baseY - productHeight;
  const shadowRx = productWidth * 0.48;
  const shadowY = baseY + Math.max(2, height * 0.004);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><radialGradient id="contact-shadow"><stop offset="0" stop-color="#111827" stop-opacity=".42"/><stop offset=".58" stop-color="#111827" stop-opacity=".2"/><stop offset="1" stop-color="#111827" stop-opacity="0"/></radialGradient><filter id="ambient-occlusion" x="-35%" y="-180%" width="170%" height="460%"><feGaussianBlur stdDeviation="${Math.max(3, height * 0.008)}"/><feDropShadow dx="0" dy="${Math.max(2, height * 0.004)}" stdDeviation="${Math.max(2, height * 0.004)}" flood-color="#020617" flood-opacity=".28"/></filter></defs><image href="${plateDataUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/><ellipse cx="${centerX.toFixed(2)}" cy="${shadowY.toFixed(2)}" rx="${shadowRx.toFixed(2)}" ry="${Math.max(8, height * 0.022).toFixed(2)}" fill="url(#contact-shadow)"/><ellipse cx="${centerX.toFixed(2)}" cy="${(baseY + height * 0.003).toFixed(2)}" rx="${(productWidth * 0.36).toFixed(2)}" ry="${Math.max(3, height * 0.008).toFixed(2)}" fill="#020617" opacity=".34" filter="url(#ambient-occlusion)"/><image href="data:image/png;base64,${cutout.base64}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${productWidth.toFixed(2)}" height="${productHeight.toFixed(2)}" preserveAspectRatio="none"/></svg>`;
}

function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  return `data:image/svg+xml;base64,${base64FromBytes(bytes)}`;
}

export async function composeAdCreative(
  env: AdCompositorEnv,
  input: AdCompositorInput,
): Promise<AdCompositorResult> {
  const dimensions =
    input.aspectRatio === "1:1"
      ? { width: 1024, height: 1024 }
      : { width: 768, height: 1280 };
  const prompt = buildArtDirectorPrompt(input);
  const cutout = parsePngDataUrl(input.cutoutDataUrl);
  const primary = await generatePlate(
    env,
    MODEL_FLUX_SCHNELL,
    prompt,
    dimensions.width,
    dimensions.height,
    input.seed,
  );
  const fallback = primary
    ? null
    : await generatePlate(
        env,
        MODEL_FLUX_KLEIN,
        prompt,
        dimensions.width,
        dimensions.height,
        input.seed,
      );
  const plate = primary ?? fallback;
  const accent = /^#[0-9A-F]{6}$/i.test(input.dominantColors[0] ?? "")
    ? input.dominantColors[0]
    : "#64748B";
  const plateDataUrl =
    plate?.dataUrl ??
    `data:image/svg+xml;base64,${base64FromBytes(new TextEncoder().encode(
      deterministicPlate(dimensions.width, dimensions.height, accent, input.textDirection),
    ))}`;
  const svg = composedSvg(
    plateDataUrl,
    cutout,
    dimensions.width,
    dimensions.height,
    input.textDirection,
  );

  return {
    image: svgDataUrl(svg),
    provider: plate ? "workers-ai-flux" : "deterministic-cutout",
    model: plate?.model,
    prompt,
    ...dimensions,
    fallbackReason: plate
      ? undefined
      : "Both Workers AI background models were unavailable; used the deterministic blank plate.",
  };
}
