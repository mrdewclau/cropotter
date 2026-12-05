import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { createNodeEngine } from "../src/adapters/node.js";
import { refineLinkedLabelBounds } from "../src/recommendation.js";
import type { PageAnalysis } from "../src/types.js";
import { labelPdf, stackedTrackingFixture } from "./fixtures.js";

let engine: Awaited<ReturnType<typeof createNodeEngine>>;
beforeAll(async () => {
  engine = await createNodeEngine();
});
afterAll(async () => engine?.dispose());

describe("suggested crop", () => {
  it("trims the instruction-width overhang and keeps the text below the barcode", () => {
    const width = 600,
      height = 800;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const fill = (x: number, y: number, w: number, h: number) => {
      for (let row = y; row < y + h; row++)
        for (let col = x; col < x + w; col++)
          data.fill(0, (row * width + col) * 4, (row * width + col) * 4 + 3);
    };
    fill(35, 48, 365, 16);
    fill(38, 101, 263, 5);
    fill(44, 165, 243, 30);
    fill(44, 440, 234, 43);
    fill(82, 488, 124, 7);
    const region = { x: 40, y: 103, width: 360, height: 387 };
    const recommendation = {
      candidateIds: ["main", "strip"],
      reason: "linked-tracking-section" as const,
      rotation: 0 as const,
      region,
    };
    const page = {
      widthPt: width,
      heightPt: height,
      candidates: [
        { id: "banner", region: { x: 35, y: 48, width: 365, height: 16 } },
      ],
      barcodes: [{ bounds: { x: 44, y: 440, width: 234, height: 43 } }],
    } as Pick<PageAnalysis, "candidates" | "barcodes" | "widthPt" | "heightPt">;
    const refined = refineLinkedLabelBounds(
      recommendation,
      page,
      { width, height, data },
      1,
    );
    expect(refined.region).toEqual({ x: 30, y: 97, width: 279, height: 402 });
    expect(refined.candidateIds).toEqual(recommendation.candidateIds);
    expect(recommendation.region).toEqual(region);
  });

  it("recommends the primary section plus its tracking strip, excluding instructions", async () => {
    const bytes = await stackedTrackingFixture();
    const analysis = await engine.analyze(bytes);
    const p = analysis.pages[0];
    expect(p.candidates).toHaveLength(3);
    expect(p.barcodes).toHaveLength(3);
    const recommended = p.recommendedCrop!;
    expect(recommended?.candidateIds).toEqual(
      p.candidates.slice(1).map(({ id }) => id),
    );
    expect(recommended.region.y).toBeGreaterThan(100);
    expect(recommended.region.y + recommended.region.height).toBeGreaterThan(
      480,
    );
    expect(recommended.rotation).toBe(0);
    const automatic = await engine.prepare(bytes);
    expect(automatic).toMatchObject({ status: "needs_review" });
    expect(automatic.prepared).toBeUndefined();
    const accepted = await engine.prepare(bytes, [
      { pageIndex: 0, region: recommended.region, rotation: 0 },
    ]);
    const prepared = accepted.prepared!;
    expect(prepared.labels).toHaveLength(1);
    expect(prepared.labels[0].sourceBarcodes).toHaveLength(3);
    expect(prepared.report.barcodes).toContainEqual(
      expect.objectContaining({
        representation: "pdf-render",
        status: "verified",
        sourceCount: 3,
        outputCount: 3,
      }),
    );
    const out = await PDFDocument.load(prepared.pdf);
    expect(out.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
    for await (const image of engine.export(prepared, {
      format: "png",
      dpi: 203,
    })) {
      expect(image.report.barcodes).toContainEqual(
        expect.objectContaining({
          representation: "png",
          dpi: 203,
          status: "verified",
          sourceCount: 3,
          outputCount: 3,
        }),
      );
    }
  }, 25000);

  it.each(["separate", "ambiguous"] as const)(
    "preserves original candidates when the lower section looks like a %s shipment",
    async (layout) => {
      const {
        pages: [p],
      } = await engine.analyze(await stackedTrackingFixture(layout));
      expect(p.candidates).toHaveLength(3);
      expect(p.recommendedCrop).toBeUndefined();
    },
  );

  it("does not change a native 4 × 6 label", async () => {
    const analysis = await engine.analyze(await labelPdf());
    expect(analysis.pages[0].candidates[0].method).toBe("native-page");
    expect(analysis.pages[0].recommendedCrop).toBeUndefined();
  });
});
