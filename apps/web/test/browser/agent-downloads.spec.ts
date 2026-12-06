import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("one setup action fits the viewport across phone, landscape and desktop", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 480],
    [320, 568],
    [393, 852],
    [568, 320],
    [844, 390],
    [701, 550],
    [1280, 720],
    [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/agents/#other-agents");
    await page.evaluate(() => document.fonts.ready);
    const copy = page.getByRole("button", {
      name: "Copy setup prompt",
      exact: true,
    });
    await expect(page.getByRole("button")).toHaveCount(1);
    await expect(copy).toBeInViewport({ ratio: 1 });
    for (const name of ["Labels", "Video Downloader", "Fit to Size"])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
        scrollX,
        scrollY,
      ]),
    ).toEqual([width, height, 0, 0]);
    expect(
      await page
        .locator(".workspace")
        .evaluate((el) => [
          el.scrollWidth <= el.clientWidth + 1,
          el.scrollHeight <= el.clientHeight + 1,
        ]),
    ).toEqual([true, true]);
    await expect(
      page.getByRole("link", { name: /download|open/i }),
    ).toHaveCount(0);
  }
});

test("copy includes all tools and the official destination, without navigation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) =>
          sessionStorage.setItem("recorded-copy", value),
      },
    });
  });
  await page.goto("/agents/#chatgpt");
  const copy = page.getByRole("button", {
    name: "Copy setup prompt",
    exact: true,
  });
  await expect(copy).toBeInViewport({ ratio: 1 });
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Copied", exact: true }),
  ).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    "Paste it into your agent to get started.",
  );
  await expect(page).toHaveURL(/\/agents\/#chatgpt$/);
  const text = await page.evaluate(() =>
    sessionStorage.getItem("recorded-copy"),
  );
  for (const phrase of [
    "https://cropotter.com/agents/guide.md#agent-setup",
    "Labels",
    "Video Downloader",
    "Fit to Size",
    "local",
    "crop-review",
    "reusable CropOtter skill",
  ])
    expect(text).toContain(phrase);
  const guide = await page.request.get("/agents/guide.md");
  expect(guide.ok()).toBe(true);
  expect(await guide.text()).toContain("## Agent setup");
});

test("clipboard failure leaves selected text on the same screen", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw Error("clipboard blocked");
        },
      },
    });
    document.execCommand = () => false;
  });
  for (const [width, height] of [[320, 480], [320, 568], [568, 320], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/agents/");
    await page.evaluate(() => document.fonts.ready);
    const copy = page.getByRole("button", { name: "Copy setup prompt", exact: true });
    await expect(copy).toBeInViewport({ ratio: 1 });
    const point = await copy.boundingBox();
    expect(point).not.toBeNull();
    await page.mouse.click(point!.x + point!.width / 2, point!.y + point!.height / 2);
    const manual = page.getByRole("textbox", { name: "CropOtter setup prompt" });
    await expect(manual).toBeFocused();
    await expect(manual).toBeInViewport({ ratio: 1 });
    await expect(copy).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: "CropOtter home" })).toBeInViewport({ ratio: 1 });
    expect(
      await manual.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd === el.value.length,
      ]),
    ).toEqual([0, true]);
    expect(
      await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
        scrollX,
        scrollY,
      ]),
    ).toEqual([width, height, 0, 0]);
    expect(
      await page.locator(".workspace").evaluate((el) => [
        el.scrollWidth <= el.clientWidth + 1,
        el.scrollHeight <= el.clientHeight + 1,
        el.scrollLeft,
        el.scrollTop,
      ]),
    ).toEqual([true, true, 0, 0]);
    await expect(page.getByRole("status")).toContainText(
      "Copy the selected prompt",
    );
    await expect(page).toHaveURL(/\/agents\/$/);
  }
});

test("setup remains reachable with enlarged text and has no accessibility violations", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/agents/#claude-desktop");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "180%";
  });
  const action = page.getByRole("button", { name: "Copy setup prompt" });
  await expect(action).toBeInViewport({ ratio: 1 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("formatter links to one agent setup page", async ({ page }, info) => {
  await page.goto("/");
  if (info.project.name !== "iphone" && info.project.name !== "android") {
    const link = page.getByRole("link", { name: "Use with your agent" });
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(link).toHaveAttribute("href", "/agents/");
  }
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Copy one setup prompt" }),
  ).toHaveAttribute("href", "/agents/");
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`tap feedback respects ${reducedMotion}, with stable layout and honest copy confirmation`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () => new Promise<void>((resolve) => {
            const copy = document.querySelector("#copy")!;
            const animations = copy.getAnimations();
            document.documentElement.dataset.pulse = String(
              animations.some(animation => animation.effect?.getTiming().duration === 240),
            );
            window.addEventListener("test-finish-copy", () => resolve(), { once: true });
          }),
        },
      });
    });
    for (const [width, height] of [[320, 480], [568, 320], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/agents/");
      await page.evaluate(() => document.fonts.ready);
      const copy = page.getByRole("button", { name: "Copy setup prompt", exact: true });
      await expect(copy).toBeInViewport({ ratio: 1 });
      const layout = () => page.evaluate(() => {
        const button = document.querySelector<HTMLElement>("#copy")!;
        const workspace = document.querySelector<HTMLElement>(".workspace")!;
        return [
          button.offsetLeft, button.offsetTop, button.offsetWidth, button.offsetHeight,
          document.documentElement.scrollWidth, document.documentElement.scrollHeight,
          scrollX, scrollY, workspace.scrollLeft, workspace.scrollTop,
          workspace.scrollWidth - workspace.clientWidth, workspace.scrollHeight - workspace.clientHeight,
        ];
      });
      const before = await layout();
      expect(before.slice(4)).toEqual([width, height, 0, 0, 0, 0, 0, 0]);
      const point = await copy.boundingBox();
      expect(point).not.toBeNull();
      await page.mouse.click(point!.x + point!.width / 2, point!.y + point!.height / 2);
      await expect(page.locator("html")).toHaveAttribute("data-pulse", String(reducedMotion === "no-preference"));
      await expect(copy).toBeInViewport({ ratio: 1 });
      expect(await layout()).toEqual(before);
      await expect(page.getByRole("button", { name: "Copied" })).toHaveCount(0);
      await page.evaluate(() => window.dispatchEvent(new Event("test-finish-copy")));
      const copied = page.getByRole("button", { name: "Copied", exact: true });
      await expect(copied).toBeFocused();
      await expect(copied).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("status")).toHaveText("Paste it into your agent to get started.");
      expect(await layout()).toEqual(before);
    }
  });
}
