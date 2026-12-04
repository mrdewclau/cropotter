import { expect, test, type Page } from "@playwright/test";

async function installProbe(page: Page) {
  const response = await page.request.get("/release.json");
  expect(response.ok()).toBe(true);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const installed = (await response.json()).release;
  let advertised = installed;
  let requests = 0;
  await page.route("**/release.json", async (route) => {
    requests++;
    await route.fulfill({ json: { release: advertised } });
  });
  await page.goto("/");
  await expect.poll(() => requests).toBeGreaterThan(0);
  return {
    set(release = "0abc1234-1234-4123-8123-123456789abc") {
      advertised = release;
    },
    async resume() {
      const prior = requests;
      await expect
        .poll(async () => {
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
          return requests;
        })
        .toBeGreaterThan(prior);
    },
  };
}

test("an open tab offers a release only after a version change and reloads on tap", async ({
  page,
}) => {
  const probe = await installProbe(page);
  const update = page.getByRole("button", { name: "Update ready" });
  await expect(update).toHaveCount(0);
  probe.set("malformed");
  await probe.resume();
  await expect(update).toHaveCount(0);
  probe.set();
  await probe.resume();
  await expect(update).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  expect((await update.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  const button = (await update.boundingBox())!;
  expect(button.x + button.width).toBeLessThanOrEqual(320);
  // A pending release never reloads the active document automatically.
  const marker = await page.evaluate(() => {
    document.documentElement.dataset.sessionProbe = "original";
    return document.documentElement.dataset.sessionProbe;
  });
  expect(marker).toBe("original");
  const navigation = page.waitForEvent("framenavigated");
  await update.click();
  await navigation;
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-session-probe",
    "original",
  );
});

test("an update preserves a pasted link, crop editor and downloadable result", async ({
  page,
}) => {
  const probe = await installProbe(page);
  const update = page.getByRole("button", { name: "Update ready" });
  await page.getByRole("tab", { name: "Paste a link" }).click();
  const draft = page.getByLabel("Your direct PDF link");
  await draft.fill("https://example.com/synthetic.pdf");
  probe.set();
  await probe.resume();
  await expect(update).toHaveCount(0);
  await expect(draft).toHaveValue("https://example.com/synthetic.pdf");
  await draft.clear();
  await expect(update).toBeVisible();
  await page.getByRole("tab", { name: "Upload PDF" }).click();
  await page.getByRole("button", { name: "Try a sample label" }).click();
  await expect(
    page.getByRole("link", { name: "Download PDF", exact: true }),
  ).toBeVisible();
  await expect(update).toHaveCount(0);
  await page.getByRole("button", { name: "Adjust crop" }).click();
  await expect(
    page.getByRole("button", { name: "Use these crops" }),
  ).toBeVisible();
  await probe.resume();
  await expect(update).toHaveCount(0);
  await page.getByRole("button", { name: "Use these crops" }).click();
  await page.getByRole("checkbox", { name: /checked the crop/i }).check();
  await expect(
    page.getByRole("link", { name: "Download PDF", exact: true }),
  ).toBeVisible();
  await expect(update).toHaveCount(0);
  await page.getByRole("button", { name: "Start a new PDF" }).click();
  await expect(update).toBeVisible();
});
