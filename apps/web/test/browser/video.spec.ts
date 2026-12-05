import { expect, test } from "@playwright/test";

test("video page prepares and saves an MP4 without navigating", async ({
  page,
}) => {
  await page.route("**/api/video-jobs", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({
      url: "https://youtu.be/BaW_jenozKc",
    });
    await route.fulfill({ status: 202, json: { id: "a".repeat(48) } });
  });
  await page.route("**/api/video-jobs/" + "a".repeat(48), (route) =>
    route.fulfill({ json: { state: "ready" } }),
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
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download MP4" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("cropotter-video.mp4");
  await expect(page.getByRole("status")).toContainText("MP4 ready");
  await expect(
    page.getByRole("link", { name: "Save MP4 again" }),
  ).toBeVisible();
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
  await page.getByRole("button", { name: "Download MP4" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Couldn't download this video.",
  );
  await expect(
    page.getByRole("button", { name: "Download MP4" }),
  ).toBeEnabled();
});

test("More opens a matching video workspace with a clear return to Labels", async ({
  page,
}) => {
  await page.route("**/api/video-status", (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const more = nav.getByRole("link", { name: "More", exact: true });
  await expect(more).toHaveCSS("color", "rgb(162, 62, 33)");
  await expect(more).toHaveCSS("border-top-width", "0px");
  await expect(nav.getByRole("button", { name: "Help" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Privacy" })).toBeVisible();
  const [video] = await Promise.all([page.waitForEvent("popup"), more.click()]);
  await expect(
    video.getByRole("heading", { name: "LET’S SAVE THAT VIDEO." }),
  ).toBeVisible();
  const videoNav = video.getByRole("navigation", { name: "Main navigation" });
  await expect(videoNav.getByRole("link", { name: "More" })).toHaveCount(0);
  const back = videoNav.getByRole("link", { name: /Labels/i });
  await expect(back).toBeInViewport();
  await expect(
    video.getByRole("button", { name: "Download MP4" }),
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
      page.getByRole("button", { name: "Download MP4" }),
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
