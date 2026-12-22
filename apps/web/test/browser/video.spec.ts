import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("video page animates processing, previews, and only saves on request", async ({
  page,
}) => {
  await page.route("**/api/video-jobs", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({
      url: "https://youtu.be/BaW_jenozKc",
    });
    await route.fulfill({ status: 202, json: { id: "a".repeat(48) } });
  });
  let polls = 0;
  await page.route("**/api/video-jobs/" + "a".repeat(48), (route) =>
    route.fulfill({
      json:
        ++polls <= 3
          ? {
              state: "preparing",
              phase: polls === 1 ? "fetching" : "preparing",
              encodedPercent: polls === 3 ? 42 : undefined,
            }
          : { state: "ready" },
    }),
  );
  await page.route(
    "**/api/video-jobs/" + "a".repeat(48) + "/preview",
    (route) =>
      route.fulfill({
        path: "apps/web/public/share/cropotter-preview-v1.mp4",
        contentType: "video/mp4",
      }),
  );
  await page.route("**/api/video-jobs/" + "a".repeat(48) + "/file", (route) =>
    route.fulfill({
      status: 200,
      contentType: "video/mp4",
      headers: {
        "Content-Disposition": 'attachment; filename="cropotter-video.mp4"',
      },
      body: Buffer.from("1234ftypisom0000"),
    }),
  );
  await page.goto("/video/");
  await expect(
    page.getByRole("heading", { name: "LET’S SAVE THAT VIDEO." }),
  ).toBeVisible();
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  let automatic = 0;
  page.on("download", () => automatic++);
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(page.getByRole("status")).toContainText("Fetching the video");
  await expect(page.locator(".video-studio-stock")).toHaveCSS(
    "animation-name",
    "studio-transport",
  );
  await expect(page.getByRole("status")).toContainText("Preparing playback");
  await expect(page.locator('[aria-current="step"]')).toContainText(
    "Prepare playback",
  );
  await expect(page.getByRole("status")).toContainText(
    "Optimizing for playback",
  );
  await expect(
    page.getByRole("progressbar", { name: "Video conversion progress" }),
  ).toHaveAttribute("value", "42");
  await expect(page.getByText("42% converted")).toBeVisible();
  const player = page.locator("video[controls]");
  await expect(player).toBeVisible();
  const playerBox = (await player.boundingBox())!;
  const headingBox = (await page
    .getByRole("heading", { name: "VIDEO PREVIEW." })
    .boundingBox())!;
  const downloadBox = (await page
    .getByRole("link", { name: "Download MP4" })
    .boundingBox())!;
  expect(headingBox.y + headingBox.height).toBeLessThan(playerBox.y);
  expect(downloadBox.y).toBeGreaterThan(playerBox.y + playerBox.height);
  expect(automatic).toBe(0);
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download MP4" }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe("cropotter-video.mp4");
  await page.getByRole("button", { name: "New link" }).click();
  await expect(page.getByLabel("Video link")).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("video page explains an unavailable post", async ({ page }) => {
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({
      status: 422,
      contentType: "application/json",
      body: JSON.stringify({ message: "Couldn't download this video." }),
    }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Couldn't download this video.",
  );
  await expect(page.getByRole("button", { name: "Open video" })).toBeEnabled();
});

test("More opens a matching video workspace with a clear return to Labels", async ({
  page,
}) => {
  await page.route("**/api/video-status", (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const more = nav.getByRole("button", { name: "More", exact: true });
  await expect(more).toHaveCSS("color", "rgb(162, 62, 33)");
  await expect(more).toHaveCSS("border-top-width", "0px");
  await expect(nav.getByRole("button", { name: "Help" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Privacy" })).toBeVisible();
  await more.click();
  const link = nav.getByRole("link", { name: "Video Downloader" });
  await expect(link).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole("link", { name: "Fit to Size" })).toBeInViewport({
    ratio: 1,
  });
  const [video] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(
    video.getByRole("heading", { name: "LET’S SAVE THAT VIDEO." }),
  ).toBeVisible();
  const videoNav = video.getByRole("navigation", { name: "Main navigation" });
  await expect(videoNav.getByRole("button", { name: "More" })).toHaveCount(0);
  const back = videoNav.getByRole("link", { name: /Labels/i });
  await expect(back).toBeInViewport();
  await expect(
    video.getByRole("button", { name: "Open video" }),
  ).toBeInViewport();
  await videoNav.getByRole("button", { name: "Privacy" }).click();
  await expect(
    video.getByRole("dialog", { name: "Video privacy" }),
  ).toBeVisible();
  await video.getByRole("button", { name: "Done" }).click();
  await back.click();
  await expect(
    video.getByRole("heading", { name: "LET’S TIDY THAT LABEL." }),
  ).toBeVisible();
});

test("video controls fit narrow and short screens", async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 664],
    [667, 375],
    [1300, 830],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/video/");
    await expect(
      page.getByRole("button", { name: "Open video" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Video link")).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("navigation").getByRole("link", { name: /Labels/ }),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("preparation fills the workspace and remains cancellable without motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const job = "/api/video-jobs/" + "b".repeat(48);
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "b".repeat(48) } }),
  );
  let deleted = false;
  await page.route("**" + job, async (route) => {
    if (route.request().method() === "DELETE") {
      deleted = true;
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({ json: { state: "preparing", phase: "checking" } });
    }
  });
  await page.goto("/video/");
  const url = page.getByLabel("Video link");
  await url.fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  const studio = page.getByRole("region", { name: "Video preparation" });
  const cancel = studio.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await expect(studio.getByRole("status")).toContainText("Checking the link");
  await expect(studio.locator(".video-studio-scan")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(url).toHaveCount(0);
  for (const [width, height] of [
    [320, 568],
    [390, 664],
    [667, 375],
    [1300, 830],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(
      studio.getByRole("list", { name: "Preparation stages" }),
    ).toBeInViewport({ ratio: 0.99 }); // WebKit rounds fractional clip edges.
    const geometry = await studio.evaluate((el) => ({
      width: el.clientWidth,
      height: el.clientHeight,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      parentWidth: el.parentElement!.clientWidth,
      parentHeight: el.parentElement!.clientHeight,
    }));
    expect(geometry.width).toBeGreaterThanOrEqual(geometry.parentWidth - 2);
    expect(geometry.height).toBeGreaterThanOrEqual(geometry.parentHeight - 2);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
    expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.height);
  }
  const a11y = await new AxeBuilder({ page })
    .include(".video-studio")
    .analyze();
  expect(a11y.violations).toEqual([]);
  await page.waitForResponse((response) => response.url().endsWith(job));
  await cancel.click();
  await expect(url).toBeFocused();
  await expect(url).toHaveValue("https://youtu.be/BaW_jenozKc");
  await expect(page.getByRole("status")).toHaveText("Canceled.");
  await expect.poll(() => deleted).toBe(true);
});

test("recovers the same video ticket after one dropped poll and accepts pasted text", async ({
  page,
}) => {
  const id = "d".repeat(48);
  let posts = 0,
    polls = 0;
  await page.route("**/api/video-jobs", (route) => {
    posts++;
    expect(route.request().postDataJSON()).toEqual({
      url: "https://youtu.be/BaW_jenozKc",
    });
    return route.fulfill({ status: 202, json: { id } });
  });
  await page.route("**/api/video-jobs/" + id, (route) => {
    if (++polls === 1) return route.abort("failed");
    return route.fulfill({ json: { state: "ready" } });
  });
  await page.route("**/api/video-jobs/" + id + "/preview", (route) =>
    route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.goto("/video/");
  await page
    .getByLabel("Video link")
    .fill("watch this: youtu.be/BaW_jenozKc 😄");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(page.getByRole("status")).toContainText("Reconnecting");
  await expect(page.locator("video[controls]")).toBeVisible();
  expect(posts).toBe(1);
  expect(polls).toBe(2);
});

test("shows server cooldown and preserves the submitted link", async ({
  page,
}) => {
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 429, headers: { "Retry-After": "2" }, json: {} }),
  );
  await page.goto("/video/");
  const input = page.getByLabel("Video link");
  await input.fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(
    page.getByRole("button", { name: /Try again in/ }),
  ).toBeDisabled();
  await expect(input).toHaveValue("https://youtu.be/BaW_jenozKc");
  await expect(page.getByRole("button", { name: "Open video" })).toBeEnabled();
});

test("expired video hides the old file action and reopens the same link", async ({
  page,
}) => {
  let posts = 0;
  const first = "e".repeat(48);
  const second = "f".repeat(48);
  await page.route("**/api/video-jobs", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      url: "https://youtu.be/BaW_jenozKc",
    });
    return route.fulfill({
      status: 202,
      json: { id: ++posts === 1 ? first : second },
    });
  });
  let firstPolls = 0;
  await page.route("**/api/video-jobs/" + first, (route) =>
    ++firstPolls === 1
      ? route.fulfill({ json: { state: "ready" } })
      : route.fulfill({ status: 404, json: { message: "Preview expired" } }),
  );
  await page.route("**/api/video-jobs/" + first + "/preview", (route) => {
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/video-jobs/" + second, (route) =>
    route.fulfill({ json: { state: "ready" } }),
  );
  await page.route("**/api/video-jobs/" + second + "/preview", (route) =>
    route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(
    page.getByRole("region", { name: "Video preview" }).getByRole("status"),
  ).toContainText("This preview expired");
  await expect(page.getByRole("link", { name: "Download MP4" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reopen video" }).click();
  await expect(
    page.getByRole("link", { name: "Download MP4" }),
  ).toHaveAttribute("href", "/api/video-jobs/" + second + "/file");
  expect(posts).toBe(2);
});

test("file-aware share prepares once and opens on the first tap without leaving the player", async ({
  page,
}) => {
  const job = "**/api/video-jobs/" + "a".repeat(48);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: ({ files }: ShareData) => files?.[0]?.type === "video/mp4",
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async ({ files }: ShareData) => {
        const saved = files?.[0];
        document.body.dataset.shareCount = String(
          Number(document.body.dataset.shareCount ?? "0") + 1,
        );
        document.body.dataset.shareActivation = String(
          navigator.userActivation?.isActive ?? true,
        );
        document.body.dataset.share = saved
          ? [saved.name, saved.type, saved.size].join(":")
          : "missing";
        // Model dismissing the OS sheet without saving.
        throw new DOMException("Canceled", "AbortError");
      },
    });
  });
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "a".repeat(48) } }),
  );
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  let fileRequests = 0;
  let release: () => void = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(job + "/preview", async (route) => {
    if (route.request().resourceType() === "fetch") {
      fileRequests++;
      await hold;
    }
    await route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    });
  });
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  const share = page.getByRole("button", { name: "Save or Share" });
  await expect(page.getByText("Getting Save or Share ready…")).toBeVisible();
  await expect(share).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download MP4" })).toBeVisible();
  await expect(page.getByLabel("Video player")).toBeVisible();
  await expect.poll(() => fileRequests).toBe(1);
  await expect(page.locator("body")).not.toHaveAttribute("data-share", /./);
  release();
  await expect(share).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-share", /./);
  await share.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-share",
    /^cropotter-video\.mp4:video\/mp4:[1-9]\d*$/,
  );
  await expect(page).toHaveURL(/\/video\/$/);
  await expect(page.getByLabel("Video player")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download MP4" })).toBeVisible();
  await expect(share).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute(
    "data-share-activation",
    "true",
  );
  await expect(page.locator(".video-share-status")).toBeEmpty();
  await share.click();
  await expect(page.locator("body")).toHaveAttribute("data-share-count", "2");
  expect(fileRequests).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("browsers without file sharing keep the normal download", async ({
  page,
}) => {
  const job = "**/api/video-jobs/" + "b".repeat(48);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "canShare", { value: () => false }),
  );
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "b".repeat(48) } }),
  );
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  let fileRequests = 0;
  await page.route(job + "/preview", (route) => {
    if (route.request().resourceType() === "fetch") fileRequests++;
    return route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    });
  });
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(page.getByRole("link", { name: "Download MP4" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save or Share" })).toHaveCount(
    0,
  );
  expect(fileRequests).toBe(0);
});

test("Save Data suppresses pre-staging and retains the direct download", async ({
  page,
}) => {
  const job = "**/api/video-jobs/" + "c".repeat(48);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: async () => {} });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "connection", {
      value: { saveData: true },
    });
  });
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "c".repeat(48) } }),
  );
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  let fileRequests = 0;
  await page.route(job + "/preview", (route) => {
    if (route.request().resourceType() === "fetch") fileRequests++;
    return route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    });
  });
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(
    page.getByText("Data Saver is on. Use Download MP4 to save a copy."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save or Share" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: "Download MP4" })).toBeVisible();
  expect(fileRequests).toBe(0);
});

test("failed pre-staging still leaves playback and download available", async ({
  page,
}) => {
  const job = "**/api/video-jobs/" + "d".repeat(48);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: async () => {} });
    Object.defineProperty(navigator, "canShare", { value: () => true });
  });
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "d".repeat(48) } }),
  );
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  await page.route(job + "/preview", (route) =>
    route.request().resourceType() === "fetch"
      ? route.fulfill({ status: 500 })
      : route.fulfill({
          path: "apps/web/public/share/cropotter-preview-v1.mp4",
          contentType: "video/mp4",
        }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(
    page.getByText("Couldn’t prepare this video. Try Download MP4."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save or Share" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Video player")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download MP4" })).toBeVisible();
});

test("opening a new link aborts the old share buffer", async ({ page }) => {
  const job = "**/api/video-jobs/" + "e".repeat(48);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: async () => {} });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      if (typeof input !== "string" || !input.endsWith("/preview"))
        return originalFetch(input, init);
      document.body.dataset.stage = "started";
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          document.body.dataset.stage = "aborted";
          reject(new DOMException("Canceled", "AbortError"));
        });
      });
    };
  });
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id: "e".repeat(48) } }),
  );
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  await page.route(job + "/preview", (route) =>
    route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-stage", "started");
  await page.getByRole("button", { name: "New link" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-stage", "aborted");
  await expect(page.getByRole("button", { name: "Save or Share" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Video link")).toBeFocused();
});

test("More opens the tools without shifting or scrolling the workspace", async ({
  page,
}) => {
  await page.route("**/api/video-status", (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  for (const [width, height] of [
    [320, 568],
    [640, 360],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const more = page.getByRole("button", { name: "More", exact: true });
    const workspace = page.locator(".app-workspace");
    const initial = await workspace.boundingBox();
    await expect(more).toBeInViewport({ ratio: 1 });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.getByRole("link", { name: "Video Downloader" }),
    ).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Fit to Size" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("link", { name: "Photos to PDF" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("link", { name: "Video to Audio" }),
    ).toBeInViewport({ ratio: 1 });
    expect(await workspace.boundingBox()).toEqual(initial);
    expect(
      await page.evaluate(() => {
        const el = document.documentElement;
        return (
          el.scrollHeight - el.clientHeight <= 1 &&
          el.scrollWidth - el.clientWidth <= 1
        );
      }),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await page.mouse.click(3, height - 6);
    await expect(more).toHaveAttribute("aria-expanded", "false");
  }
  await page.unroute("**/api/video-status");
  await page.route("**/api/video-status", (route) =>
    route.fulfill({ json: { enabled: false } }),
  );
  await page.reload();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("link", { name: "Fit to Size" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Video Downloader" }),
  ).toHaveCount(0);
});

test("X links fit the Video Downloader screen without scrolling", async ({
  page,
}) => {
  await page.route("**/api/video-jobs", async (route) => {
    expect(route.request().postDataJSON().url).toBe(
      "https://x.com/example/status/123/video/1?s=46",
    );
    await route.fulfill({
      status: 422,
      json: { message: "This test post is unavailable." },
    });
  });
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [640, 360],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/video/");
    const types = page.getByRole("list", { name: "Supported link types" });
    await expect(types.getByText("X", { exact: true })).toBeInViewport({
      ratio: 1,
    });
    const open = page.getByRole("button", { name: "Open video" });
    await expect(open).toBeInViewport({ ratio: 1 });
    await page
      .getByLabel("Video link")
      .fill("Watch this: x.com/example/status/123/video/1?s=46");
    await open.click();
    await expect(
      page.getByText("This test post is unavailable."),
    ).toBeVisible();
    await expect(open).toBeInViewport({ ratio: 1 });
    const scroll = await page
      .locator("html, body, .app-workspace")
      .evaluateAll((els) =>
        els.map((el) =>
          Math.max(
            el.scrollHeight - el.clientHeight,
            el.scrollWidth - el.clientWidth,
          ),
        ),
      );
    expect(Math.max(...scroll)).toBeLessThanOrEqual(1);
  }
});

test("sends the current video straight to Audio and can return without preparing again", async ({
  page,
}) => {
  const id = "f".repeat(48);
  const job = "**/api/video-jobs/" + id;
  let posted = 0;
  await page.route("**/api/video-jobs", (route) => {
    posted++;
    return route.fulfill({ status: 202, json: { id } });
  });
  await page.route(job, (route) => route.fulfill({ json: { state: "ready" } }));
  await page.route(job + "/preview", (route) =>
    route.fulfill({
      path: "apps/web/test/fixtures/audio-tone.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://youtu.be/BaW_jenozKc");
  await page.getByRole("button", { name: "Open video" }).click();
  const extract = page.getByRole("button", { name: "Extract audio" });
  await expect(extract).toBeInViewport({ ratio: 1 });
  await extract.click();
  await expect(
    page.getByRole("heading", { name: "Audio ready." }),
  ).toBeVisible();
  const back = page.getByRole("button", { name: "Back to video" });
  const download = page.getByRole("link", { name: "Download audio" });
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(download).toBeInViewport({ ratio: 1 });
  expect(await download.getAttribute("download")).toBe(
    "cropotter-video-audio.m4a",
  );
  await back.click();
  await expect(extract).toBeInViewport({ ratio: 1 });
  expect(posted).toBe(1);
});

test("X GIF preview loops and offers both download formats on a short viewport", async ({
  page,
}) => {
  const id = "d".repeat(48);
  await page.setViewportSize({ width: 375, height: 600 });
  await page.route("**/api/video-jobs", (route) =>
    route.fulfill({ status: 202, json: { id } }),
  );
  await page.route("**/api/video-jobs/" + id, (route) =>
    route.fulfill({ json: { state: "ready", animation: true, gif: true } }),
  );
  await page.route("**/api/video-jobs/" + id + "/preview", (route) =>
    route.fulfill({
      path: "apps/web/public/share/cropotter-preview-v1.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/video-jobs/" + id + "/gif", (route) =>
    route.fulfill({
      contentType: "image/gif",
      headers: {
        "Content-Disposition": 'attachment; filename="cropotter-animation.gif"',
      },
      body: Buffer.from("GIF89a"),
    }),
  );
  await page.goto("/video/");
  await page.getByLabel("Video link").fill("https://x.com/example/status/123");
  await page.getByRole("button", { name: "Open video" }).click();
  const player = page.getByLabel("Animated GIF preview");
  await expect(player).toHaveJSProperty("loop", true);
  await expect(player).toHaveJSProperty("muted", true);
  const gif = page.getByRole("link", { name: "Download GIF" });
  const mp4 = page.getByRole("link", { name: "Download MP4" });
  for (const action of [gif, mp4]) {
    await expect(action).toBeInViewport({ ratio: 1 });
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight,
    ),
  ).toBe(true);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    gif.click(),
  ]);
  expect(download.suggestedFilename()).toBe("cropotter-animation.gif");
});
