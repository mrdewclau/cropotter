import { checkAbort } from "./errors.js";
import { gray } from "./pixels.js";
import { contains } from "./geometry.js";
import type {
  Candidate,
  CropRecommendation,
  PageAnalysis,
  Raster,
  Rect,
} from "./types.js";

type PageEvidence = Pick<
  PageAnalysis,
  "candidates" | "barcodes" | "hasAnnotations"
>;
export type TextLandmark = { x: number; y: number; text: string };

function candidatePairs(page: PageEvidence) {
  if (
    page.hasAnnotations ||
    page.candidates.length < 2 ||
    page.candidates.length > 8 ||
    page.candidates.some((candidate) => candidate.method === "native-page")
  )
    return [];

  const sorted = [...page.candidates].sort((a, b) => a.region.y - b.region.y);
  const pairs = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [upper, lower] = [sorted[i], sorted[i + 1]];
    const [a, b] = [upper.region, lower.region];
    const width = Math.min(a.width, b.width);
    const gap = b.y - (a.y + a.height);
    const x = Math.min(a.x, b.x);
    const region = {
      x,
      y: a.y,
      width: Math.max(a.x + a.width, b.x + b.width) - x,
      height: b.y + b.height - a.y,
    };
    const outside = sorted.filter((c) => c !== upper && c !== lower);
    if (
      width < 100 ||
      Math.abs(a.x - b.x) > width * 0.08 ||
      Math.abs(a.x + a.width - b.x - b.width) > width * 0.08 ||
      gap < -1 ||
      gap > Math.min(24, width * 0.075) ||
      a.height < width * 0.64 ||
      b.height < 24 ||
      b.height > Math.min(a.height * 0.48, width * 0.44) ||
      region.height / region.width < 1.04 ||
      region.height / region.width > 1.85 ||
      outside.some(
        ({ region: r }) =>
          r.y + r.height > region.y - 1 || r.height > r.width * 0.22,
      ) ||
      !page.barcodes.some((code) => contains(a, code.bounds, 2)) ||
      !page.barcodes.some((code) => contains(b, code.bounds, 2)) ||
      page.barcodes.some((code) => !contains(region, code.bounds, 2))
    )
      continue;
    pairs.push({ upper, lower, region, outside });
  }
  return pairs;
}

export function hasRecommendationGeometry(page: PageEvidence): boolean {
  return candidatePairs(page).length > 0;
}

function within(region: Rect, item: TextLandmark) {
  return (
    item.x >= region.x - 1 &&
    item.x <= region.x + region.width + 1 &&
    item.y >= region.y - 1 &&
    item.y <= region.y + region.height + 1
  );
}

const tracking = /\btracking\b/;
const destination = /\b(?:deliver\s+to|ship\s+to|recipient|consignee)\b/;
const sender = /\b(?:from|sender|return\s+address|shipper)\b/;
const service = /\b(?:parcel\s+select|postage\s+paid)\b/;
const evs = /\be\s*[-–—]?\s*vs\b/;
const instruction = /\b(?:ship\s+with.{0,65}\bonly|do\s+not|instructions?)\b/;

export function suggestLabelCrop(
  page: PageEvidence,
  text: TextLandmark[],
): CropRecommendation | undefined {
  // Text stays in memory; only a generic reason and the original box IDs leave
  // this function. In particular neither addresses nor barcodes become hints.
  const forCrop = ({ region }: Candidate) =>
    text
      .filter((item) => within(region, item))
      .map((item) => item.text)
      .join(" ")
      .toLowerCase();
  const matches = candidatePairs(page).filter(({ upper, lower, outside }) => {
    const main = forCrop(upper);
    const strip = forCrop(lower);
    return (
      tracking.test(main) &&
      (destination.test(main) || service.test(main)) &&
      tracking.test(strip) &&
      !destination.test(strip) &&
      !sender.test(strip) &&
      !service.test(strip) &&
      // Shared eVS terminology links the main label and its trailing strip.
      // A matching edge or the presence of two barcodes alone is not enough.
      evs.test(strip) &&
      (evs.test(main) || service.test(main)) &&
      outside.every((crop) => instruction.test(forCrop(crop)))
    );
  });
  if (matches.length !== 1) return;
  const { upper, lower, region } = matches[0];
  return {
    region,
    rotation: 0,
    candidateIds: [upper.id, lower.id],
    reason: "linked-tracking-section",
  };
}

// Candidate splits can inherit the full ink width of an unrelated instruction
// banner. Re-measure the chosen label strip, with a small guard band to recover
// glyphs at the original edge, while leaving the original candidates editable.
export function refineLinkedLabelBounds(
  recommendation: CropRecommendation,
  page: Pick<PageAnalysis, "candidates" | "barcodes" | "widthPt" | "heightPt">,
  raster: Raster,
  scale: number,
): CropRecommendation {
  const r = recommendation.region;
  const priorBottom = Math.max(
    0,
    ...page.candidates
      .filter(
        (c) => !recommendation.candidateIds.includes(c.id) && c.region.y < r.y,
      )
      .map((c) => c.region.y + c.region.height),
  );
  const topLimit = Math.max(0, priorBottom + 1);
  const band = 8;
  const x0 = Math.max(0, Math.floor((r.x - band) * scale));
  const y0 = Math.max(0, Math.floor(Math.max(topLimit, r.y - band) * scale));
  const x1 = Math.min(raster.width, Math.ceil((r.x + r.width + band) * scale));
  const y1 = Math.min(
    raster.height,
    Math.ceil((r.y + r.height + band) * scale),
  );
  let left = x1,
    right = -1,
    top = y1,
    bottom = -1;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (gray(raster.data, (y * raster.width + x) * 4) < 248) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  if (right < left || bottom < top) return recommendation;

  const barcodes = page.barcodes.map((b) => b.bounds);
  const x = Math.max(
    0,
    Math.min(left / scale, ...barcodes.map((b) => b.x)) - 8,
  );
  const y = Math.max(
    topLimit,
    Math.min(top / scale, ...barcodes.map((b) => b.y)) - 4,
  );
  const endX = Math.min(
    page.widthPt,
    Math.max((right + 1) / scale, ...barcodes.map((b) => b.x + b.width)) + 8,
  );
  const endY = Math.min(
    page.heightPt,
    Math.max((bottom + 1) / scale, ...barcodes.map((b) => b.y + b.height)) + 4,
  );
  const region = { x, y, width: endX - x, height: endY - y };
  if (
    region.height <= region.width ||
    !barcodes.every((b) => contains(region, b))
  )
    return recommendation;
  return { ...recommendation, region };
}

type TextChunk = {
  items: Array<{ str?: string; height?: number; transform?: number[] }>;
};

export async function readLabelLandmarks(
  stream: ReadableStream<TextChunk>,
  point: (x: number, y: number) => number[],
  signal?: AbortSignal,
): Promise<TextLandmark[]> {
  const reader = stream.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  const items: TextLandmark[] = [];
  let count = 0;
  try {
    while (true) {
      checkAbort(signal);
      const chunk = await reader.read();
      checkAbort(signal);
      if (chunk.done) return items;
      for (const item of chunk.value.items) {
        if (++count > 500) return [];
        if (!item.str?.trim() || !item.transform) continue;
        const [x, y] = point(
          item.transform[4],
          item.transform[5] + (item.height ?? 0) / 2,
        );
        if (Number.isFinite(x) && Number.isFinite(y))
          items.push({ x, y, text: item.str.slice(0, 160) });
      }
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
  }
}
