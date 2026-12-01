export type TextDirection = "rtl" | "ltr";

export interface Rect { x: number; y: number; width: number; height: number; }
export interface AdZones {
  logoZone: Rect; headlineZone: Rect; productZone: Rect;
  offerZone: Rect | null; priceZone: Rect | null; brandContactZone: Rect;
}
export interface FittedText { lines: string[]; fontSize: number; lineHeight: number; direction: TextDirection; }

const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

export function createAdZones(
  width: number,
  height: number,
  options: { offer?: boolean; price?: boolean } = {},
  direction: TextDirection = "rtl",
): AdZones {
  const gutter = Math.round(width * 0.06);
  const logoWidth = 180;
  const logoZone = {
    x: direction === "rtl" ? width - gutter - logoWidth : gutter,
    y: gutter,
    width: logoWidth,
    height: 180,
  };
  const headlineZone = {
    x: gutter,
    y: Math.round(height * 0.64),
    width: width - gutter * 2,
    height: Math.round(height * 0.16),
  };
  const brandContactZone = {
    x: 0,
    y: Math.round(height * 0.87),
    width,
    height: height - Math.round(height * 0.87),
  };
  const commercialY = Math.round(height * 0.8);
  const commercialHeight = Math.round(height * 0.07);
  const commercialWidth = Math.floor((width - gutter * 2 - 24) / 2);
  const priceZone = options.price
    ? {
        x: direction === "rtl" ? Math.round(width / 2) + 12 : gutter,
        y: commercialY,
        width: commercialWidth,
        height: commercialHeight,
      }
    : null;
  const offerZone = options.offer
    ? {
        x: direction === "rtl" ? gutter : Math.round(width / 2) + 12,
        y: commercialY,
        width: commercialWidth,
        height: commercialHeight,
      }
    : null;
  return {
    logoZone, headlineZone,
    productZone: {
      x: gutter,
      y: Math.round(height * 0.13),
      width: width - gutter * 2,
      height: Math.round(height * 0.45),
    },
    offerZone, priceZone, brandContactZone,
  };
}

export function assertZonesDoNotOverlap(zones: AdZones): boolean {
  const active = Object.values(zones).filter((zone): zone is Rect => Boolean(zone));
  return active.every((zone, index) => active.slice(index + 1).every(other => !overlap(zone, other)));
}

const GLYPH_WIDTH_RATIO = 0.58;

function wrapWords(words: string[], chars: number): string[] {
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    if (word.length > chars) {
      if (line) {
        lines.push(line);
        line = "";
      }
      for (let index = 0; index < word.length; index += chars) {
        lines.push(word.slice(index, index + chars));
      }
      continue;
    }

    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= chars || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function fitText(text: string, zone: Rect, direction: TextDirection, maxFontSize = 72, minFontSize = 20): FittedText {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const width = Math.max(1, zone.width);
  const height = Math.max(1, zone.height);
  for (let fontSize = maxFontSize; fontSize >= minFontSize; fontSize -= 2) {
    const chars = Math.max(1, Math.floor(width / (fontSize * GLYPH_WIDTH_RATIO)));
    const lines = wrapWords(words, chars);
    const lineHeight = Math.round(fontSize * 1.25);
    if (lines.length * lineHeight <= height) return { lines, fontSize, lineHeight, direction };
  }

  let fontSize = Math.max(8, minFontSize);
  let lineHeight = Math.round(fontSize * 1.25);
  if (lineHeight > height) {
    fontSize = Math.max(8, Math.floor(height / 1.25));
    lineHeight = Math.round(fontSize * 1.25);
  }
  const chars = Math.max(1, Math.floor(width / (fontSize * GLYPH_WIDTH_RATIO)));
  const maxLines = Math.max(1, Math.floor(height / lineHeight));
  const joined = words.join(" ");
  const lines: string[] = [];
  for (let index = 0; index < joined.length; index += chars) {
    lines.push(joined.slice(index, index + chars));
  }
  return {
    lines: lines.slice(0, maxLines).length ? lines.slice(0, maxLines) : [""],
    fontSize,
    lineHeight,
    direction,
  };
}
