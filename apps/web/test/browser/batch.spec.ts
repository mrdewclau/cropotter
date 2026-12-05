import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { stackedTrackingFixture } from "../../../../packages/engine/test/fixtures.js";

test("batches multiple PDFs, isolates a bad one, and exports one ordered 4×6 file", async ({
  page,
}) => {
  const sample = await page.request.get("/sample-label.pdf");
  expect(sample.ok()).toBe(true);
  const buffer = await sample.body();
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles([
    { name: "first.pdf", mimeType: "application/pdf", buffer },
    {
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("not a PDF"),
    },
    { name: "last.pdf", mimeType: "application/pdf", buffer },
  ]);
  const output = page.getByRole("button", { name: "Prepare batch PDF" });
  await expect(
    page.getByText("2 formatted labels", { exact: false }),
  ).toBeVisible({ timeout: 40_000 });
  await expect(output).toBeDisabled();
  expect(await page.locator(".batch-filename").allTextContents()).toEqual([
    "first.pdf",
    "broken.pdf",
    "last.pdf",
  ]);
  await page.getByRole("button", { name: "Remove broken.pdf" }).click();
  await expect(output).toBeEnabled();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await output.click();
  const downloadable = page.getByRole("link", { name: "Download batch PDF" });
  await expect(downloadable).toBeVisible();
  const pending = page.waitForEvent("download");
  await downloadable.click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe("cropotter-batch-4x6.pdf");
  const doc = await PDFDocument.load(await readFile((await file.path())!));
  expect(doc.getPages().map((p) => p.getSize())).toEqual([
    { width: 288, height: 432 },
    { width: 288, height: 432 },
  ]);
});

test("keeps a flagged file out of printing until it is cropped and checked", async ({
  page,
}) => {
  const sample = await page.request.get("/sample-label.pdf");
  const buffer = await sample.body();
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles([
    { name: "routine.pdf", mimeType: "application/pdf", buffer },
    {
      name: "split.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await stackedTrackingFixture()),
    },
  ]);
  const output = page.getByRole("button", { name: "Prepare batch PDF" });
  await expect(
    page.getByText("Crop review needed", { exact: true }),
  ).toBeVisible({ timeout: 40_000 });
  await expect(output).toBeDisabled();
  await page.getByRole("button", { name: "Review crop for split.pdf" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("region", { name: "Suggested crop" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Use these crops" }).click();
  const ack = page.getByRole("checkbox", {
    name: /checked every label and barcode in split.pdf/i,
  });
  await expect(ack).toBeVisible();
  await expect(output).toBeDisabled();
  await page
    .getByRole("button", { name: "Preview labels for split.pdf" })
    .click();
  const preview = page
    .getByRole("dialog")
    .getByRole("img", { name: "Formatted label 1" });
  for (const [width, height] of [
    [390, 844],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(preview).toBeVisible();
    const dimensions = (await preview.boundingBox())!;
    expect(dimensions.width / dimensions.height).toBeCloseTo(2 / 3, 2);
    expect(dimensions.y + dimensions.height).toBeLessThanOrEqual(height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Close preview" }).click();
  await ack.check();
  await expect(output).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  const bounds = (await output.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(568);
});
