import AxeBuilder from "@axe-core/playwright";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

function samplePhoto(width: number, height: number, orientation?: 6) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  for (const [x, y, color] of [
    [0, 0, "#f00000"],
    [0.5, 0, "#00e500"],
    [0, 0.5, "#0000f0"],
    [0.5, 0.5, "#fff000"],
  ] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(x * width, y * height, width / 2, height / 2);
  }
  const original = canvas.toBuffer("image/jpeg");
  // EXIF TIFF writer: one little-endian, unsigned-short orientation tag.
  const exif = Buffer.from(
    "ffe1002245786966000049492a0008000000010012010300010000000600000000000000",
    "hex",
  );
  return orientation
    ? Buffer.concat([original.subarray(0, 2), exif, original.subarray(2)])
    : original;
}

function imageFile(name: string, buffer: Buffer) {
  return { name, buffer, mimeType: "image/jpeg" };
}

async function noOverflow(page: Page) {
  expect(
    await page
      .locator("html, body, .photos-pdf-workspace, .photos-pdf-card")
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
  ).toBeLessThanOrEqual(1);
}

async function downloadPdf(page: Page) {
  await page.getByRole("button", { name: "Make PDF" }).click();
  const downloadButton = page.getByRole("link", { name: "Download PDF" });
  await expect(downloadButton).toBeInViewport({ ratio: 1 });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    downloadButton.click(),
  ]);
  expect(download.suggestedFilename()).toBe("cropotter-photos.pdf");
  return PDFDocument.load(await readFile((await download.path())!));
}

async function imageColors(doc: PDFDocument, pageNumber: number) {
  const resources = doc.getPage(pageNumber).node.Resources()!;
  const imageDict = resources.lookup(PDFName.of("XObject"), PDFDict);
  expect(imageDict.keys()).toHaveLength(1);
  const img = imageDict.lookup(imageDict.keys()[0]!);
  if (!(img instanceof PDFRawStream)) throw new Error("Missing JPEG stream.");

  const bitmap = await loadImage(Buffer.from(img.getContents()));
  const canvas = createCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  return [0.15, 0.85].map(
    (x) =>
      ctx.getImageData(
        Math.floor(bitmap.width * x),
        Math.floor(bitmap.height * 0.15),
        1,
        1,
      ).data,
  );
}

test("reorder rotated, tall and landscape photos; export exactly one upright image per page locally", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  const [tool] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Photos to PDF" }).click(),
  ]);
  await expect(
    tool.getByRole("heading", { name: "Photos to PDF." }),
  ).toBeVisible();
  const network: string[] = [];
  tool.on("request", (req) => {
    if (
      /^https?:/.test(req.url()) &&
      (!req.url().startsWith(new URL("/", baseURL).href) ||
        req.method() !== "GET" ||
        !!req.postData() ||
        req.url().includes("/api/"))
    )
      network.push(req.url());
  });
  await tool
    .getByLabel("Choose photos", { exact: true })
    .setInputFiles([
      imageFile("receipt.jpg", samplePhoto(180, 900)),
      imageFile("rotated.jpg", samplePhoto(384, 256, 6)),
      imageFile("landscape.jpg", samplePhoto(600, 300)),
    ]);
  await expect(tool.getByText("Page 1 of 3")).toBeVisible();
  await tool.getByRole("button", { name: "Next" }).click();
  await expect(tool.getByText("rotated.jpg")).toBeVisible();
  await tool.getByRole("button", { name: "Move earlier" }).click();
  await expect(tool.getByText("Page 1 of 3")).toBeVisible();
  await expect(tool.getByText("rotated.jpg")).toBeVisible();
  const pdf = await downloadPdf(tool);
  expect(pdf.getPageCount()).toBe(3);
  expect(pdf.getPages().map((p) => p.getHeight() / p.getWidth())).toEqual([
    1.5, 5, 0.5,
  ]);
  const [blue, red] = await imageColors(pdf, 0);
  expect(blue![2]! - blue![0]!).toBeGreaterThan(100);
  expect(red![0]! - red![2]!).toBeGreaterThan(100);
  const [receiptRed, receiptGreen] = await imageColors(pdf, 1);
  expect(receiptRed![0]! - receiptRed![1]!).toBeGreaterThan(100);
  expect(receiptGreen![1]! - receiptGreen![0]!).toBeGreaterThan(100);
  expect(network).toEqual([]);
  await tool.getByRole("button", { name: "Remove photo" }).click();
  await expect(tool.getByRole("link", { name: "Download PDF" })).toHaveCount(0);
  await expect(tool.getByText("Page 1 of 2")).toBeVisible();
});

test("essential controls and full preview stay on one screen", async ({
  page,
}, info) => {
  await page.goto("/photos-to-pdf/");
  for (const [width, height] of [
    [320, 480],
    [393, 852],
    [568, 320],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Choose photos" }),
    ).toBeInViewport({ ratio: 1 });
    await noOverflow(page);
    await page
      .getByLabel("Choose photos", { exact: true })
      .setInputFiles([
        imageFile("a-very-long-receipt-filename.jpg", samplePhoto(100, 650)),
        imageFile("landscape.jpg", samplePhoto(600, 300)),
      ]);
    await expect(page.getByAltText("Selected page preview")).toBeInViewport({
      ratio: 1,
    });
    for (const name of [
      "Next",
      "Move later",
      "Remove photo",
      "Add photos",
      "Make PDF",
    ])
      await expect(page.getByRole("button", { name })).toBeInViewport({
        ratio: 1,
      });
    await noOverflow(page);
    await page.getByRole("button", { name: "Make PDF" }).click();
    await expect(
      page.getByRole("link", { name: "Download PDF" }),
    ).toBeInViewport({ ratio: 1 });
    await noOverflow(page);
    if (
      ["chromium", "iphone"].includes(info.project.name) &&
      [393, 1440].includes(width)
    )
      await page.screenshot({
        path: info.outputPath(`photos-pdf-${width}.png`),
      });
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("a bad photo is reported without losing good pages; native HEIC exports upright", async ({
  page,
}) => {
  await page.goto("/photos-to-pdf/");
  const fixture = await readFile(
    new URL("../fixtures/orientation.heic", import.meta.url),
  );
  const native = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/heic;base64," + data;
    return image.decode().then(
      () => true,
      () => false,
    );
  }, fixture.toString("base64"));
  await page
    .getByLabel("Choose photos", { exact: true })
    .setInputFiles([
      imageFile("broken.jpg", Buffer.from("not a photo")),
      {
        name: "iPhone-original.HEIC",
        mimeType: "application/octet-stream",
        buffer: fixture,
      },
      imageFile("good.jpg", samplePhoto(320, 240)),
    ]);
  await expect(page.getByRole("alert")).toContainText(
    `${native ? "1 photo" : "2 photos"} not added`,
  );
  const pdf = await downloadPdf(page);
  expect(pdf.getPageCount()).toBe(native ? 2 : 1);
  if (native) {
    const [blue, red] = await imageColors(pdf, 0);
    expect(blue![2]! - blue![0]!).toBeGreaterThan(60);
    expect(red![0]! - red![2]!).toBeGreaterThan(60);
  }
});
