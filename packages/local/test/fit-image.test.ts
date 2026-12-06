import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fitLocalImage } from "../src/fit-image.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "cropotter-fit-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function sample() {
  const canvas = createCanvas(224, 172);
  const ctx = canvas.getContext("2d");
  const data = ctx.createImageData(canvas.width, canvas.height);
  let n = 0x12df0;
  for (let i = 0; i < data.data.length; i += 4) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    data.data[i] = n >>> 24;
    data.data[i + 1] = n >>> 16;
    data.data[i + 2] = n >>> 8;
    data.data[i + 3] = i < 224 * 4 * 10 ? 0 : 255;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

test("identifies bytes, retains under-cap files exactly, and refuses overwrites", async () => {
  const original = await sample().encode("png");
  await writeFile(join(root, "mislabeled.jpg"), original);
  const params = {
    input: "mislabeled.jpg",
    output: "result.png",
    maxBytes: 1_000_000,
  };
  const result = await fitLocalImage(params, { workspace: root });
  expect(result).toMatchObject({
    format: "png",
    sourcePreserved: true,
    inputBytes: original.length,
    outputBytes: original.length,
  });
  expect(await readFile(join(root, "result.png"))).toEqual(original);
  await expect(fitLocalImage(params, { workspace: root })).rejects.toThrow(
    /already exists/i,
  );
});

test("converts JPEG and WebP with bounded results and a white JPEG background", async () => {
  await writeFile(join(root, "input.png"), await sample().encode("png"));
  const before = await readFile(join(root, "input.png"));
  for (const [format, output, mime] of [
    ["jpeg", "result.jpg", "image/jpeg"],
    ["webp", "result.webp", "image/webp"],
  ] as const) {
    const result = await fitLocalImage(
      { input: "input.png", output, format, maxBytes: 9_000 },
      { workspace: root },
    );
    expect(result.mimeType).toBe(mime);
    const raw = await readFile(join(root, output));
    expect(raw.length).toBeLessThanOrEqual(9_000);
    expect(raw.length).toBeLessThanOrEqual(before.length);
    if (format === "jpeg") {
      const decoded = await loadImage(raw);
      const check = createCanvas(decoded.width, decoded.height).getContext(
        "2d",
      );
      check.drawImage(decoded, 0, 0);
      expect(check.getImageData(0, 0, 1, 1).data[0]).toBeGreaterThan(240);
    }
  }
  expect(await readFile(join(root, "input.png"))).toEqual(before);
});

test("converts under-cap PNG target without exceeding original JPG size", async () => {
  const canvas = sample();
  const original = await canvas.encode("jpeg", 40);
  await writeFile(join(root, "small.jpg"), original);
  const result = await fitLocalImage(
    { input: "small.jpg", output: "new.png", format: "png", maxBytes: 100_000 },
    { workspace: root },
  );
  expect(result.outputBytes).toBeLessThanOrEqual(original.length);
});

test("rejects path escapes, network URLs, symlinks, and oversized image headers", async () => {
  const inside = join(root, "image.png");
  await writeFile(inside, await sample().encode("png"));
  await symlink(inside, join(root, "link.png"));
  for (const [input, output] of [
    ["https://example.com/img.png", "out.png"],
    ["../image.png", "out.png"],
    ["link.png", "out.png"],
    ["image.png", "../out.png"],
  ] as const) {
    await expect(
      fitLocalImage({ input, output }, { workspace: root }),
    ).rejects.toThrow();
  }
  const bad = await readFile(inside);
  bad.writeUInt32BE(20_000, 16);
  await writeFile(join(root, "huge.png"), bad);
  await expect(
    fitLocalImage(
      { input: "huge.png", output: "out.png" },
      { workspace: root },
    ),
  ).rejects.toThrow(/24 megapixels/i);
});
