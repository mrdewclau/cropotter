import { expect, test } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { readFile } from "node:fs/promises";
import {
  labelPdf,
  stackedTrackingFixture,
} from "../../../../packages/engine/test/fixtures.js";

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
  await expect(
    page.getByRole("link", { name: "Download this label" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Confirm the crop review to download."),
  ).toBeVisible();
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

test("downloads the displayed label from a batch as an unchanged single-page PDF", async ({
  page,
}) => {
  const original = await PDFDocument.load(await labelPdf());
  const different = await PDFDocument.load(
    await labelPdf({ format: "QRCode" }),
  );
  const source = await PDFDocument.create();
  for (const input of [original, different])
    source.addPage((await source.copyPages(input, [0]))[0]!);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "two-labels.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await source.save()),
    },
    {
      name: "third.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await labelPdf()),
    },
  ]);
  const full = page.getByRole("button", { name: "Prepare batch PDF" });
  await expect(full).toBeEnabled({ timeout: 40000 });
  await page
    .getByRole("button", { name: "Preview labels for two-labels.pdf" })
    .click();
  const dialog = page.getByRole("dialog");
  const single = dialog.getByRole("link", { name: "Download this label" });
  await expect(single).toBeInViewport({ ratio: 1 });
  await single.evaluate((element) => {
    if (
      (element as HTMLAnchorElement).download !== "two-labels-label-1-4x6.pdf"
    )
      throw Error("wrong initial selection");
  });
  await expect(
    dialog.getByRole("button", { name: "Next label" }),
  ).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("button", { name: "Next label" }).click();
  await expect(single).toHaveAttribute(
    "download",
    "two-labels-label-2-4x6.pdf",
  );
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [640, 360],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(single).toBeInViewport({ ratio: 1 });
    await expect(
      dialog.getByRole("button", { name: "Close preview" }),
    ).toBeInViewport({ ratio: 1 });
    const preview = dialog.getByRole("img", { name: "Formatted label 2" });
    await expect(preview).toBeInViewport({ ratio: 0.99 });
    expect(
      await dialog.evaluate((el) =>
        Math.max(
          el.scrollHeight - el.clientHeight,
          el.scrollWidth - el.clientWidth,
        ),
      ),
    ).toBeLessThanOrEqual(1);
  }
  const [item] = await Promise.all([
    page.waitForEvent("download"),
    single.click(),
  ]);
  const solo = await PDFDocument.load(await readFile((await item.path())!));
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await full.click();
  const batchLink = page.getByRole("link", { name: "Download batch PDF" });
  const [batchFile] = await Promise.all([
    page.waitForEvent("download"),
    batchLink.click(),
  ]);
  const batch = await PDFDocument.load(
    await readFile((await batchFile.path())!),
  );
  expect(solo.getPageCount()).toBe(1);
  expect(batch.getPageCount()).toBe(3);
  expect(solo.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
  function imageBytes(p: ReturnType<PDFDocument["getPage"]>) {
    const imgs = p.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    return imgs
      .keys()
      .map((key) =>
        Buffer.from((imgs.lookup(key) as PDFRawStream).getContents()).toString(
          "base64",
        ),
      );
  }
  expect(imageBytes(solo.getPage(0))).toEqual(imageBytes(batch.getPage(1)));
  expect(imageBytes(solo.getPage(0))).not.toEqual(imageBytes(batch.getPage(0)));
});

test("a multi-label PDF offers the current label and preserves full PDF export", async ({
  page,
}) => {
  const source = await PDFDocument.create();
  const sample = await PDFDocument.load(await labelPdf());
  for (let i = 0; i < 2; i++)
    source.addPage((await source.copyPages(sample, [0]))[0]!);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles({
    name: "multi.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await source.save()),
  });
  const full = page.getByRole("link", { name: "Download PDF", exact: true });
  const thisLabel = page.getByRole("link", {
    name: "Download this label",
    exact: true,
  });
  await expect(thisLabel).toHaveAttribute("download", /label-1-4x6\.pdf$/, {
    timeout: 40000,
  });
  await page.getByRole("button", { name: "Next label" }).click();
  await expect(thisLabel).toHaveAttribute("download", /label-2-4x6\.pdf$/);
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [640, 360],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(thisLabel).toBeInViewport({ ratio: 1 });
    await expect(full).toBeInViewport({ ratio: 1 });

    await expect
      .poll(
        async () =>
          await page
            .locator("html, body, .app-workspace, .result-actions")
            .evaluateAll((els) =>
              Math.max(
                ...els.map((el) =>
                  Math.max(
                    el.scrollWidth - el.clientWidth,
                    el.scrollHeight - el.clientHeight,
                  ),
                ),
              ),
            ),
      )
      .toBeLessThanOrEqual(1);
  }
});
