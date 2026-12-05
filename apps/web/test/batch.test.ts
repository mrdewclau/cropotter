import { PDFDocument, PDFName, degrees } from "pdf-lib";
import { expect, it } from "vitest";
import type { PreparedDocument } from "../../../packages/engine/src/types.js";
import {
  combinePreparedLabels,
  MAX_BATCH_BYTES,
  validateBatch,
} from "../src/lib/batch.js";

async function prepared(marker: number, width = 288, rotation = 0) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([width, 432]);
  page.setArtBox(marker, 0, width - marker, 432);
  page.setRotation(degrees(rotation));
  return {
    pdf: await pdf.save(),
    labels: [{ id: "label-1" }],
  } as PreparedDocument;
}

it("caps the number and total input bytes", () => {
  expect(() =>
    validateBatch(Array.from({ length: 11 }, () => ({ size: 1 }))),
  ).toThrow("up to 10");
  expect(() => validateBatch([{ size: MAX_BATCH_BYTES }, { size: 1 }])).toThrow(
    "25 MB",
  );
  expect(() => validateBatch([{ size: MAX_BATCH_BYTES }])).not.toThrow();
});
it("combines prepared pages in file order without changing 4 × 6 sizing", async () => {
  const a = await prepared(12),
    b = await prepared(7);
  const output = await PDFDocument.load(await combinePreparedLabels([a, b]));
  expect(
    output.catalog.get(PDFName.of("ViewerPreferences"))?.toString(),
  ).toContain("/PrintScaling /None");
  expect(
    output
      .getPages()
      .map((p) => [p.getWidth(), p.getHeight(), p.getArtBox().x]),
  ).toEqual([
    [288, 432, 12],
    [288, 432, 7],
  ]);
});
it("rejects empty, oversized, rotated, and non-label inputs and respects abort", async () => {
  const a = await prepared(0);
  await expect(combinePreparedLabels([])).rejects.toThrow("1 to 50");
  await expect(combinePreparedLabels(Array(51).fill(a))).rejects.toThrow(
    "1 to 50",
  );
  await expect(combinePreparedLabels([await prepared(0, 612)])).rejects.toThrow(
    "4 × 6",
  );
  await expect(
    combinePreparedLabels([await prepared(0, 288, 90)]),
  ).rejects.toThrow("4 × 6");
  await expect(combinePreparedLabels([a], AbortSignal.abort())).rejects.toThrow(
    /abort/i,
  );
});

it("copies only the selected 4×6 page without changing its content or print scaling", async () => {
  const input = await PDFDocument.create();
  for (const x of [12, 23, 34]) {
    const page = input.addPage([288, 432]);
    page.setArtBox(x, 0, 288 - x, 432);
    page.drawRectangle({ x, y: 72, width: 4, height: 9 });
  }
  const source = {
    pdf: await input.save(),
    labels: [{}, {}, {}],
  } as PreparedDocument;
  const { copyPreparedLabel } = await import("../src/lib/batch.js");
  const pdf = await PDFDocument.load(await copyPreparedLabel(source, 1));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
  expect(pdf.getPage(0).getArtBox().x).toBe(23);
  expect(
    pdf.catalog.get(PDFName.of("ViewerPreferences"))?.toString(),
  ).toContain("/PrintScaling /None");
  await expect(copyPreparedLabel(source, -1)).rejects.toThrow("Choose a label");
  await expect(copyPreparedLabel(source, 3)).rejects.toThrow("Choose a label");
  await expect(copyPreparedLabel(await prepared(0, 612), 0)).rejects.toThrow(
    "4 × 6",
  );
  await expect(
    copyPreparedLabel(source, 0, AbortSignal.abort()),
  ).rejects.toThrow(/abort/i);
});
