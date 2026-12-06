import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { BlobSource, Input, MP4, WEBM } from "mediabunny";

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test("extracts only the original audio locally and offers another video", async ({
  page,
}, info) => {
  const origin = new URL(info.project.use.baseURL!).origin;
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || new URL(request.url()).origin !== origin)
      requests.push(request.url());
  });
  const response = await page.goto("/audio/");
  expect(response?.headers()["content-security-policy"]).toContain(
    "media-src 'self' blob:",
  );
  const ext =
    info.project.name === "android"
      ? "webm"
      : info.project.name === "iphone"
        ? "mov"
        : "mp4";
  const useWebm = ext === "webm";
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture(`audio-tone.${ext}`));
  await expect(
    page.getByRole("heading", { name: "Audio ready." }),
  ).toBeVisible();
  const player = page.getByLabel("Extracted audio preview");
  if (
    (await player.evaluate(
      (node: HTMLAudioElement) =>
        !!node.canPlayType(
          node.src ? "audio/mp4; codecs=mp4a.40.2" : "audio/mp4",
        ),
    )) &&
    !useWebm
  ) {
    await expect
      .poll(() => player.evaluate((node: HTMLAudioElement) => node.duration))
      .toBeGreaterThan(1);
  }
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download audio" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `audio-tone-audio.${useWebm ? "webm" : "m4a"}`,
  );
  const bytes = await readFile((await download.path())!);
  const media = new Input({
    source: new BlobSource(new Blob([Uint8Array.from(bytes)])),
    formats: [MP4, WEBM],
  });
  try {
    expect(await media.getVideoTracks()).toHaveLength(0);
    expect(await media.getAudioTracks()).toHaveLength(1);
    expect(await (await media.getPrimaryAudioTrack())?.getCodec()).toBe(
      useWebm ? "opus" : "aac",
    );
    expect(await media.computeDuration()).toBeGreaterThan(1.2);
    expect((await media.getMetadataTags()).title).toBeUndefined();
  } finally {
    media.dispose();
  }
  expect(requests).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Another video" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("link", { name: "Download audio" }),
  ).toBeInViewport({ ratio: 1 });
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("audio-silent.mp4"));
  await expect(page.getByRole("alert")).toHaveText(
    "This video has no audio track.",
  );
  await expect(page.getByRole("link", { name: "Download audio" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Choose video" }),
  ).toBeVisible();
});

test("fits short portrait, landscape, and desktop screens with actions in view", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/audio/");
    await expect(
      page.getByRole("button", { name: "Choose video" }),
    ).toBeInViewport({ ratio: 1 });
    await page
      .locator('input[type="file"]')
      .setInputFiles(fixture("audio-tone.mp4"));
    await expect(
      page.getByRole("link", { name: "Download audio" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Extracted audio preview")).toBeInViewport({
      ratio: 1,
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
