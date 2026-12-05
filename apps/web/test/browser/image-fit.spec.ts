import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function upload(page: Page, mime = "image/png") {
  const encoded = await page.evaluate((type) => {
    const canvas = document.createElement("canvas");
    canvas.width = 500;
    canvas.height = 300;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    let seed = 1234;
    for (let i = 0; i < image.data.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        image.data[i + j] = seed >>> 24;
      }
      image.data[i + 3] = i ? 255 : 0;
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL(type).split(",")[1]!;
  }, mime);
  await page.getByLabel("Choose or drop a photo").setInputFiles({
    name: mime === "image/jpeg" ? "sample.jpg" : "sample.png",
    mimeType: mime,
    buffer: Buffer.from(encoded, "base64"),
  });
}

test("Fit to Size creates a real under-limit file locally and fits mobile screens", async ({
  page,
}) => {
  await page.goto("/");
  const [fit] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Fit to Size" }).click(),
  ]);
  await expect(
    fit.getByRole("heading", { name: "Fit to Size." }),
  ).toBeVisible();
  await upload(fit);
  const outgoing: string[] = [];
  fit.on("request", (request) => {
    if (/^https?:/.test(request.url()) && request.resourceType() !== "font")
      outgoing.push(request.url());
  });
  await fit.getByLabel("Maximum size (MB)").fill("0.020");
  await fit.getByRole("button", { name: "Make it fit" }).click();
  await expect(fit.getByAltText("Original photo")).toBeVisible();
  await expect(fit.getByAltText("Converted photo")).toBeVisible();
  await expect(fit.getByRole("status")).toContainText("Original unchanged");
  const [download] = await Promise.all([
    fit.waitForEvent("download"),
    fit.getByRole("link", { name: "Download JPG" }).click(),
  ]);
  const bytes = await readFile((await download.path())!);
  expect(bytes.length).toBeLessThanOrEqual(20_000);
  expect(bytes.readUInt16BE(0)).toBe(0xffd8);
  expect(download.suggestedFilename()).toBe("sample-cropotter.jpg");
  expect(outgoing).toEqual([]);
  expect(
    await fit.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page: fit }).analyze()).violations).toEqual(
    [],
  );
});

test("Fit to Size can convert without a cap; changing settings hides the old export", async ({
  page,
}) => {
  await page.goto("/fit");
  await expect(page).toHaveURL(/\/fit\/$/);
  await upload(page, "image/jpeg");
  await page.getByLabel("Fit under a file limit").uncheck();
  await expect(page.getByLabel("Maximum size (MB)")).toHaveCount(0);
  await page.getByLabel("Output format").selectOption("png");
  await page.getByRole("button", { name: "Convert photo" }).click();
  await expect(page.getByText("500 × 300")).toHaveCount(2);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download PNG" }).click(),
  ]);
  const bytes = await readFile((await download.path())!);
  expect(bytes.readUInt32BE(0)).toBe(0x89504e47);
  await page.getByLabel("Output format").selectOption("jpeg");
  await expect(page.getByRole("link", { name: "Download PNG" })).toHaveCount(0);
});

test("Fit to Size reports an impossible file limit without offering an oversized download", async ({
  page,
}) => {
  await page.goto("/fit/");
  await upload(page);
  await page.getByLabel("Output format").selectOption("png");
  // Make each encode exceed the cap to cover the guaranteed hard-limit branch.
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (callback) =>
      callback(new Blob([new Uint8Array(2000)], { type: "image/png" }));
  });
  await page.getByLabel("Maximum size (MB)").fill("0.001");
  await page.getByRole("button", { name: "Make it fit" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Couldn’t reach that limit",
  );
  await expect(page.getByRole("link", { name: "Download PNG" })).toHaveCount(0);
});
