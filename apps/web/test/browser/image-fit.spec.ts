import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function upload(
  page: Page,
  mime = "image/png",
  quality?: number,
  width = 500,
  height = 300,
) {
  const encoded = await page.evaluate(
    ({ type, quality, width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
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
      return canvas.toDataURL(type, quality).split(",")[1]!;
    },
    { type: mime, quality, width, height },
  );
  const uploaded = Buffer.from(encoded, "base64");
  await page.getByLabel("Choose or drop a photo").setInputFiles({
    name: mime === "image/jpeg" ? "sample.jpg" : "sample.png",
    mimeType: mime,
    buffer: uploaded,
  });
  return uploaded;
}

test("Fit to Size creates a real under-limit file locally and fits mobile screens", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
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
  await page.getByRole("button", { name: "Edit settings" }).click();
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

test("Fit to Size keeps an already-under-limit JPG byte for byte, with no scrolling", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [393, 664],
    [640, 360],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/fit/");
    const original = await upload(page, "image/jpeg", 0.42);
    const make = page.getByRole("button", { name: "Use original" });
    await expect(
      page.getByText("No compression needed", { exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(/bytes · 2 MB limit/)).toBeVisible();
    await expect(make).toBeInViewport({ ratio: 1 });
    await make.click();
    const save = page.getByRole("link", { name: "Download original" });
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("button", { name: "Edit settings" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("status")).toContainText(
      "No compression needed",
    );
    const sizes = await page
      .locator(
        "html, body, .image-fit-workspace, .image-fit-card, .image-fit-stage",
      )
      .evaluateAll((elements) =>
        elements.map((el) =>
          Math.max(
            el.scrollHeight - el.clientHeight,
            el.scrollWidth - el.clientWidth,
          ),
        ),
      );
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      save.click(),
    ]);
    expect(await readFile((await file.path())!)).toEqual(original);
  }
});

test("Fit to Size does not return a larger file when converting with the limit on", async ({
  page,
}) => {
  await page.goto("/fit/");
  await upload(page, "image/jpeg", 0.42);
  await page.getByLabel("Output format").selectOption("png");
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (callback) =>
      callback(new Blob([new Uint8Array(500_000)], { type: "image/png" }));
  });
  await page.getByRole("button", { name: "Make it fit" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "without making the file bigger",
  );
  await expect(page.getByRole("link", { name: "Download PNG" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Make it fit" }),
  ).toBeInViewport({ ratio: 1 });
});

test("Fit to Size previews and replaces a local source before either action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/fit/");
  await page
    .locator(".brand img")
    .evaluate((el: HTMLImageElement) => el.decode());
  const external: string[] = [];
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && req.resourceType() !== "font")
      external.push(req.url());
  });
  await upload(page, "image/png");
  const photo = page.getByAltText("Selected photo preview");
  await expect(photo).toBeInViewport({ ratio: 1 });
  const first = await photo.getAttribute("src");
  expect(first).toMatch(/^blob:/);
  await upload(page, "image/jpeg", 0.4);
  await expect(photo).not.toHaveAttribute("src", first!);
  await expect(photo).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Use original" }),
  ).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Fit under a file limit").uncheck();
  await expect(photo).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Convert photo" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0);
  expect(external).toEqual([]);
});

test("Fit to Size keeps square, portrait and wide previews inside their slots", async ({
  page,
}) => {
  for (const [width, height, photoWidth, photoHeight] of [
    [393, 670, 722, 724],
    [393, 670, 400, 900],
    [320, 568, 740, 260],
    [640, 360, 340, 950],
    [1440, 900, 400, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/fit/");
    await upload(page, "image/jpeg", 0.45, photoWidth, photoHeight);
    const source = page.getByAltText("Selected photo preview");
    await expect(source).toBeInViewport({ ratio: 0.99 });
    const bounds = await source.boundingBox();
    const tile = await page.locator(".image-fit-pick").boundingBox();
    const copy = await page.locator(".fit-pick-copy").boundingBox();
    expect(bounds!.width).toBeGreaterThan(16);
    expect(bounds!.height).toBeGreaterThan(16);
    expect(bounds!.y).toBeGreaterThanOrEqual(tile!.y);
    expect(bounds!.x).toBeGreaterThanOrEqual(tile!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      tile!.x + tile!.width + 1,
    );
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
      tile!.y + tile!.height + 1,
    );
    const overlapsCopy =
      bounds!.x < copy!.x + copy!.width &&
      bounds!.x + bounds!.width > copy!.x + 1 &&
      bounds!.y < copy!.y + copy!.height &&
      bounds!.y + bounds!.height > copy!.y + 1;
    expect(overlapsCopy).toBe(false);
    expect(await source.evaluate((el) => getComputedStyle(el).objectFit)).toBe(
      "contain",
    );
    await page.getByRole("button", { name: "Use original" }).click();
    const result = page.getByAltText("Original photo");
    await expect(result).toBeInViewport({ ratio: 0.99 });
    const resultBox = await result.boundingBox();
    const frame = await page
      .locator(".image-fit-previews figure")
      .boundingBox();
    expect(resultBox!.x).toBeGreaterThanOrEqual(frame!.x);
    expect(resultBox!.y).toBeGreaterThanOrEqual(frame!.y);
    expect(resultBox!.x + resultBox!.width).toBeLessThanOrEqual(
      frame!.x + frame!.width + 1,
    );
    expect(resultBox!.y + resultBox!.height).toBeLessThanOrEqual(
      frame!.y + frame!.height + 1,
    );
    const caption = await page
      .locator(".image-fit-previews figcaption")
      .boundingBox();
    expect(resultBox!.y + resultBox!.height).toBeLessThanOrEqual(
      caption!.y + 1,
    );
    await expect(
      page.getByRole("link", { name: "Download original" }),
    ).toBeInViewport({ ratio: 1 });
  }
});

test("Fit to Size shares the actual photo in one tap and keeps Download", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      value: ({ files }: ShareData) => !!files?.[0]?.type.startsWith("image/"),
    });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: ShareData) => {
        const file = files?.[0];
        document.body.dataset.shareName = file?.name;
        document.body.dataset.shareSize = String(file?.size);
        document.body.dataset.shareType = file?.type;
        document.body.dataset.shareActivation = String(
          navigator.userActivation?.isActive,
        );
        throw new DOMException("Dismissed", "AbortError");
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/fit/");
  const original = await upload(page, "image/jpeg", 0.4);
  await page.getByRole("button", { name: "Use original" }).click();
  const share = page.getByRole("button", { name: "Save or Share" });
  const download = page.getByRole("link", { name: "Download original" });
  await expect(share).toBeInViewport({ ratio: 1 });
  await expect(download).toBeInViewport({ ratio: 1 });
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-share-name",
    /./,
  );
  await share.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-name",
    "sample.jpg",
  );
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-type",
    "image/jpeg",
  );
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-size",
    String(original.length),
  );
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-share-activation",
    "false",
  );
  await expect(page.getByRole("status")).toContainText(
    "Original kept unchanged",
  );
  await page.getByRole("button", { name: "Edit settings" }).click();
  await page.getByLabel("Fit under a file limit").uncheck();
  await page.getByLabel("Output format").selectOption("png");
  await page.getByRole("button", { name: "Convert photo" }).click();
  await share.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-name",
    "sample-cropotter.png",
  );
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-type",
    "image/png",
  );
  await expect(page.getByRole("link", { name: "Download PNG" })).toBeInViewport(
    { ratio: 1 },
  );
  expect(
    await page
      .locator(".image-fit-workspace")
      .evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
});

test("Fit to Size keeps direct download when native sharing is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "canShare", { value: () => false }),
  );
  await page.goto("/fit/");
  await upload(page, "image/jpeg", 0.4);
  await page.getByRole("button", { name: "Use original" }).click();
  await expect(page.getByRole("button", { name: "Save or Share" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Download original" }),
  ).toBeInViewport({ ratio: 1 });
});

test("HEIC opens upright and fits to JPG locally where native decoding exists", async ({
  page,
}) => {
  const buffer = await readFile(
    new URL("../fixtures/orientation.heic", import.meta.url),
  );
  const outgoing: string[] = [];
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [640, 360],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/fit/");
    const native = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/heic;base64," + data;
      try {
        await image.decode();
        return true;
      } catch {
        return false;
      }
    }, buffer.toString("base64"));
    let monitor = (req: { url(): string; resourceType(): string }) => {
      if (/^https?:/.test(req.url()) && req.resourceType() !== "font")
        outgoing.push(req.url());
    };
    page.on("request", monitor);
    await page.getByLabel("Choose or drop a photo").setInputFiles({
      name: "iPhone-original.HEIC",
      mimeType: "application/octet-stream",
      buffer,
    });
    if (!native) {
      await expect(page.getByRole("alert")).toContainText(
        "Try current Safari or a JPG copy.",
      );
      await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
      expect(
        await page.getByRole("button", { name: "Make it fit" }).isDisabled(),
      ).toBe(true);
    } else {
      const preview = page.getByAltText("Selected photo preview");
      await expect(preview).toBeInViewport({ ratio: 0.99 });
      expect(
        await preview.evaluate((im: HTMLImageElement) => [
          im.naturalWidth,
          im.naturalHeight,
        ]),
      ).toEqual([256, 384]);
      await page.getByLabel("Maximum size (MB)").fill("0.004");
      const make = page.getByRole("button", { name: "Make it fit" });
      await expect(make).toBeInViewport({ ratio: 1 });
      await make.click();
      const save = page.getByRole("link", { name: "Download JPG" });
      await expect(save).toBeInViewport({ ratio: 1 });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        save.click(),
      ]);
      const bytes = await readFile((await download.path())!);
      expect(bytes.length).toBeLessThanOrEqual(4000);
      expect(bytes.readUInt16BE(0)).toBe(0xffd8);
      expect(download.suggestedFilename()).toBe(
        "iPhone-original-cropotter.jpg",
      );
      const result = page.getByAltText("Converted photo");
      for (const photo of [page.getByAltText("Original photo"), result]) {
        const top = await photo.evaluate(async (img: HTMLImageElement) => {
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d")!;
          ctx.drawImage(img, 0, 0);
          return [0.15, 0.85].map((x) =>
            Array.from(
              ctx.getImageData(
                Math.floor(canvas.width * x),
                Math.floor(canvas.height * 0.15),
                1,
                1,
              ).data,
            ).slice(0, 3),
          );
        });
        const [blue, red] = top;
        expect(blue![2]! - blue![0]!).toBeGreaterThan(60);
        expect(red![0]! - red![2]!).toBeGreaterThan(60);
      }
      expect(
        await result.evaluate(
          (im: HTMLImageElement) => im.naturalHeight / im.naturalWidth,
        ),
      ).toBeCloseTo(1.5, 1);
    }
    const scroll = await page
      .locator(
        "html, body, .image-fit-workspace, .image-fit-card, .image-fit-stage",
      )
      .evaluateAll((els) =>
        els.map((el) =>
          Math.max(
            el.scrollWidth - el.clientWidth,
            el.scrollHeight - el.clientHeight,
          ),
        ),
      );
    expect(Math.max(...scroll)).toBeLessThanOrEqual(1);
    page.off("request", monitor);
  }
  expect(outgoing).toEqual([]);
});

test("a pasted screenshot opens in Fit without uploading or scrolling", async ({
  page,
}) => {
  await page.goto("/fit/");
  const button = page.getByRole("button", { name: "Paste photo" });
  await expect(button).toBeInViewport({ ratio: 1 });
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 60;
    canvas.height = 40;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "orange";
    ctx.fillRect(0, 0, 60, 40);
    const data = await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob!)),
    );
    const transfer = new DataTransfer();
    transfer.items.add(new File([data], "image.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
    });
    // Firefox intentionally omits clipboard data from its synthetic constructor.
    Object.defineProperty(event, "clipboardData", { value: transfer });
    document.body.dispatchEvent(event);
  });
  await expect(page.getByAltText("Selected photo preview")).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByText("pasted-photo.png")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Make it fit" }),
  ).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.scrollingElement!.scrollHeight),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
});

test("Paste photo button accepts an image and keeps the preview if clipboard access is blocked", async ({
  page,
}) => {
  await page.goto("/fit/");
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 30;
    let calls = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        read: async () => {
          if (calls++) throw new DOMException("Denied", "NotAllowedError");
          return [
            {
              types: ["image/png"],
              getType: () => new Promise((resolve) => canvas.toBlob(resolve)),
            },
          ];
        },
      },
    });
  });
  const paste = page.getByRole("button", { name: "Paste photo" });
  await paste.click();
  await expect(page.getByAltText("Selected photo preview")).toBeVisible();
  await paste.click();
  await expect(page.getByRole("alert")).toContainText(
    "Clipboard access wasn’t available",
  );
  await expect(page.getByAltText("Selected photo preview")).toBeVisible();
});
