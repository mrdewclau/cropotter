import { expect, test } from "@playwright/test";

test("video page prepares and saves an MP4 without navigating", async ({
  page,
}) => {
  await page.route("**/api/video", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({
      url: "https://youtu.be/BaW_jenozKc",
    });
    await route.fulfill({
      status: 200,
      contentType: "video/mp4",
      body: Buffer.from("1234ftypisom0000"),
    });
  });
  await page.goto("/video/");
  await expect(
    page.getByRole("heading", { name: "Paste it. Save it." }),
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
  await page.route("**/api/video", (route) =>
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
