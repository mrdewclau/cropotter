import { heicExtents } from "./heic.js";

export const formats = {
  jpeg: { label: "JPG", mime: "image/jpeg", extension: "jpg" },
  png: { label: "PNG", mime: "image/png", extension: "png" },
  webp: { label: "WebP", mime: "image/webp", extension: "webp" },
} as const;
export type ImageFormat = keyof typeof formats;
export type SourceImageFormat = ImageFormat | "heic";
export type ImageSize = { width: number; height: number };
export const MAX_IMAGE_BYTES = 25_000_000;
const MAX_PIXELS = 24_000_000;
const MAX_DIMENSION = 8_192;
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_CANVAS_DIMENSION = 4_096;
const unsupported = "Choose a still JPG, PNG, WebP, or HEIC photo.";

export function sourceInfo(
  input: ArrayBuffer,
): ImageSize & { format: SourceImageFormat } {
  const b = new Uint8Array(input);
  const d = new DataView(input);
  const tag = (offset: number, text: string) =>
    offset + text.length <= b.length &&
    Array.from(text).every((c, i) => b[offset + i] === c.charCodeAt(0));
  if (
    b.length >= 24 &&
    d.getUint32(0) === 0x89504e47 &&
    d.getUint32(4) === 0x0d0a1a0a &&
    tag(12, "IHDR")
  ) {
    for (let p = 8; p + 12 <= b.length; ) {
      const length = d.getUint32(p);
      if (length > b.length - p - 12) break;
      if (tag(p + 4, "acTL")) throw new Error(unsupported);
      if (tag(p + 4, "IDAT")) break;
      p += length + 12;
    }
    return { width: d.getUint32(16), height: d.getUint32(20), format: "png" };
  }
  if (tag(0, "RIFF") && tag(8, "WEBP")) {
    for (let p = 12; p + 8 <= b.length; ) {
      const length = d.getUint32(p + 4, true);
      const data = p + 8;
      if (length > b.length - data) break;
      if (tag(p, "VP8X") && length >= 10) {
        if (b[data]! & 2) throw new Error(unsupported);
        const u24 = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
        return {
          width: 1 + u24(data + 4),
          height: 1 + u24(data + 7),
          format: "webp",
        };
      }
      if (tag(p, "VP8L") && length >= 5 && b[data] === 0x2f) {
        const size = d.getUint32(data + 1, true);
        return {
          width: 1 + (size & 0x3fff),
          height: 1 + ((size >>> 14) & 0x3fff),
          format: "webp",
        };
      }
      if (
        tag(p, "VP8 ") &&
        length >= 10 &&
        b[data + 3] === 0x9d &&
        b[data + 4] === 1 &&
        b[data + 5] === 0x2a
      ) {
        return {
          width: d.getUint16(data + 6, true) & 0x3fff,
          height: d.getUint16(data + 8, true) & 0x3fff,
          format: "webp",
        };
      }
      p = data + length + (length % 2);
    }
  }
  if (b.length >= 4 && d.getUint16(0) === 0xffd8) {
    for (let p = 2; p + 4 <= b.length; ) {
      if (b[p++] !== 0xff) break;
      while (b[p] === 0xff) p++;
      const marker = b[p++];
      if (
        marker === undefined ||
        marker === 0xda ||
        marker === 0xd9 ||
        p + 2 > b.length
      )
        break;
      const length = d.getUint16(p);
      if (length < 2 || length > b.length - p) break;
      if (
        length >= 7 &&
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      )
        return {
          width: d.getUint16(p + 5),
          height: d.getUint16(p + 3),
          format: "jpeg",
        };
      p += length;
    }
  }
  const extents = heicExtents(d);
  if (extents) {
    // Check the full image, auxiliary images and tiles, not just the thumbnail.
    let largest = extents[0]!;
    for (const extent of extents) {
      checkDimensions(extent);
      if (extent.width * extent.height > largest.width * largest.height)
        largest = extent;
    }
    return { ...largest, format: "heic" };
  }
  throw new Error(unsupported);
}

export function sourceSize(input: ArrayBuffer): ImageSize {
  const { width, height } = sourceInfo(input);
  return { width, height };
}

export function imageFitPolicy(
  source: { format: SourceImageFormat; bytes: number },
  outputFormat: ImageFormat,
  limit?: number,
): { keepOriginal: boolean; limit?: number; noGrowth: boolean } {
  if (limit === undefined) return { keepOriginal: false, noGrowth: false };
  return {
    keepOriginal: source.format === outputFormat && source.bytes <= limit,
    limit: Math.min(limit, source.bytes),
    noGrowth: source.bytes <= limit,
  };
}

export function checkDimensions({ width, height }: ImageSize) {
  if (
    width < 1 ||
    height < 1 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_PIXELS
  )
    throw new Error(
      "Choose an image up to 24 megapixels and 8,192 pixels per side.",
    );
}

export function checkByteLimit(value: string) {
  if (!value.trim()) throw new Error("Enter a file limit in MB.");
  const mb = Number(value);
  if (!Number.isFinite(mb) || mb < 0.001 || mb > 25)
    throw new Error("Enter a file limit from 0.001 to 25 MB.");
  return Math.floor(mb * 1_000_000);
}

const sizes = [1, 0.82, 0.66, 0.5, 0.36, 0.25, 0.16, 0.1, 0.06];
export async function makeImage(
  image: HTMLImageElement,
  format: ImageFormat,
  limit: number | undefined,
  signal: AbortSignal,
) {
  const { naturalWidth: sourceWidth, naturalHeight: sourceHeight } = image;
  checkDimensions({ width: sourceWidth, height: sourceHeight });
  const initial = Math.min(
    1,
    MAX_CANVAS_DIMENSION / Math.max(sourceWidth, sourceHeight),
    Math.sqrt(MAX_CANVAS_PIXELS / (sourceWidth * sourceHeight)),
  );
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: format !== "jpeg" });
  if (!context) throw new Error("This browser could not prepare the image.");
  const { mime } = formats[format];
  async function encode(quality: number) {
    signal.throwIfAborted();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, quality),
    );
    signal.throwIfAborted();
    if (!blob || blob.type !== mime)
      throw new Error(
        `This browser cannot export ${formats[format].label}. Choose another format.`,
      );
    return blob;
  }
  try {
    for (const reduction of limit === undefined ? [1] : sizes) {
      signal.throwIfAborted();
      const width = Math.max(1, Math.floor(sourceWidth * initial * reduction));
      const height = Math.max(
        1,
        Math.floor(sourceHeight * initial * reduction),
      );
      canvas.width = width;
      canvas.height = height;
      if (format === "jpeg") {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
      }
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, width, height);
      const top = await encode(0.94);
      if (limit === undefined || top.size <= limit)
        return { blob: top, width, height };
      if (format === "png") continue;
      let low = 0.38;
      let high = 0.94;
      let best = await encode(low);
      if (best.size > limit) continue;
      // Seek a better-looking result at this resolution. Always recheck actual bytes.
      for (let i = 0; i < 5; i++) {
        const quality = (low + high) / 2;
        const candidate = await encode(quality);
        if (candidate.size <= limit) {
          low = quality;
          best = candidate;
        } else high = quality;
      }
      return { blob: best, width, height };
    }
    throw new Error(
      "Couldn’t reach that limit. Try a larger limit or switch formats.",
    );
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}
