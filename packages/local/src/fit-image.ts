import { createCanvas, loadImage } from "@napi-rs/canvas";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, open, realpath, unlink } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { z } from "zod";
import {
  checkDimensions,
  formats,
  imageFitPolicy,
  MAX_IMAGE_BYTES,
  sourceInfo,
} from "../../../apps/web/src/lib/image-fit.js";

export const fitImageSchema = z
  .object({
    input: z.string().min(1).max(4096),
    output: z.string().min(1).max(4096),
    format: z.enum(["jpeg", "png", "webp"]).optional(),
    maxBytes: z.number().int().min(1000).max(MAX_IMAGE_BYTES).optional(),
  })
  .strict();
export class FitImageError extends Error {}
type FitArgs = z.infer<typeof fitImageSchema>;

function within(root: string, path: string) {
  const tail = relative(root, path);
  return !isAbsolute(tail) && tail !== ".." && !tail.startsWith(".." + sep);
}

function explicitPath(workspace: string, value: string) {
  if (
    value.includes("\0") ||
    (!isAbsolute(value) && /^[a-z][a-z\d+.-]*:/i.test(value)) ||
    value.startsWith("//") ||
    value.startsWith("\\\\")
  ) {
    throw new FitImageError(
      "Use a local file path, not a URL or network share.",
    );
  }
  return resolve(workspace, value);
}

async function stableParent(root: string, file: string) {
  const parent = await realpath(dirname(file));
  if (!within(root, parent))
    throw new FitImageError("Choose a file inside the agent workspace.");
  return join(parent, basename(file));
}

const scales = [1, 0.82, 0.66, 0.5, 0.36, 0.25, 0.16, 0.1, 0.06];
let busy = false;
export async function fitLocalImage(
  raw: FitArgs,
  options: {
    workspace?: string;
    signal?: AbortSignal;
  } = {},
) {
  const args = fitImageSchema.parse(raw);
  const { signal } = options;
  signal?.throwIfAborted();
  const workspace = resolve(options.workspace ?? process.cwd());
  if (busy)
    throw new FitImageError(
      "Fit to Size is busy. Retry after the current image is finished.",
    );
  busy = true;
  try {
    const root = await realpath(workspace);
    const input = await stableParent(root, explicitPath(workspace, args.input));
    const output = await stableParent(
      root,
      explicitPath(workspace, args.output),
    );
    const entry = await lstat(input);
    if (!entry.isFile())
      throw new FitImageError("Choose a regular local JPG, PNG, or WebP file.");
    if (entry.size < 1 || entry.size > MAX_IMAGE_BYTES)
      throw new FitImageError("Choose an image up to 25 MB.");
    const handle = await open(
      input,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    let bytes: Buffer;
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.ino !== entry.ino ||
        opened.dev !== entry.dev ||
        opened.size !== entry.size
      )
        throw new FitImageError("The input changed. Select it again.");
      const fixed = Buffer.alloc(entry.size + 1);
      let read = 0;
      while (read < fixed.length) {
        signal?.throwIfAborted();
        const chunk = await handle.read(fixed, read, fixed.length - read, read);
        if (!chunk.bytesRead) break;
        read += chunk.bytesRead;
      }
      if (read !== entry.size)
        throw new FitImageError("The input changed. Select it again.");
      bytes = fixed.subarray(0, read);
    } finally {
      await handle.close();
    }
    // Keep the browser's magic-byte policy, header pixel limits, and animation rejection.
    const source = (() => {
      try {
        const info = sourceInfo(Uint8Array.from(bytes).buffer);
        checkDimensions(info);
        return info;
      } catch (error) {
        throw new FitImageError(
          error instanceof Error
            ? error.message
            : "Choose an image up to 24 megapixels and 8,192 pixels per side.",
        );
      }
    })();
    if (source.format === "heic")
      throw new FitImageError(
        "This local tool accepts still JPG, PNG, or WebP. For HEIC, use Fit to Size in a compatible browser.",
      );
    const format = args.format ?? source.format;
    const ext = extname(output).toLowerCase();
    if (
      ext !== "." + formats[format].extension &&
      !(format === "jpeg" && ext === ".jpeg")
    )
      throw new FitImageError(
        "Use an output filename with the selected format’s extension.",
      );
    try {
      await lstat(output);
      throw new FitImageError(
        "The output already exists. Choose a new filename.",
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
    }

    const policy = imageFitPolicy(
      { format: source.format, bytes: bytes.length },
      format,
      args.maxBytes,
    );
    signal?.throwIfAborted();
    // Native decode even in passthrough mode verifies that this is a readable still.
    let image;
    try {
      image = await loadImage(bytes);
    } catch {
      throw new FitImageError(
        "Couldn’t read that image. Choose a valid still JPG, PNG, or WebP.",
      );
    }
    let { width, height } = image;
    checkDimensions({ width, height });
    let outputBytes = bytes;

    if (!policy.keepOriginal) {
      const initial = Math.min(
        1,
        4096 / Math.max(width, height),
        Math.sqrt(16_000_000 / (width * height)),
      );
      const canvas = createCanvas(1, 1);
      let result: Buffer | undefined;
      try {
        for (const reduction of policy.limit === undefined ? [1] : scales) {
          signal?.throwIfAborted();
          canvas.width = Math.max(
            1,
            Math.floor(image.width * initial * reduction),
          );
          canvas.height = Math.max(
            1,
            Math.floor(image.height * initial * reduction),
          );
          const context = canvas.getContext("2d");
          context.imageSmoothingQuality = "high";
          if (format === "jpeg") {
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
          }
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const encode = (quality: number) =>
            format === "png"
              ? canvas.encode("png")
              : canvas.encode(format, quality);
          const top = await encode(94);
          if (policy.limit === undefined || top.length <= policy.limit) {
            result = top;
            break;
          }
          if (format === "png") continue;
          let low = 38,
            high = 94;
          let best = await encode(low);
          if (best.length > policy.limit) continue;
          for (let i = 0; i < 5; i++) {
            signal?.throwIfAborted();
            const quality = Math.floor((low + high) / 2);
            const candidate = await encode(quality);
            if (candidate.length <= policy.limit) {
              low = quality;
              best = candidate;
            } else high = quality;
          }
          result = best;
          break;
        }
        if (!result || result.length > MAX_IMAGE_BYTES)
          throw new FitImageError(
            "Couldn’t reach that limit. Try a larger limit or switch formats.",
          );
        outputBytes = result;
        width = canvas.width;
        height = canvas.height;
      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
    }
    signal?.throwIfAborted();
    // No overwrite, including a destination created by another process after validation.
    const temporary = join(
      dirname(output),
      ".cropotter-" + randomUUID() + ".tmp",
    );
    const writer = await open(temporary, "wx", 0o600);
    try {
      try {
        await writer.writeFile(outputBytes);
      } finally {
        await writer.close();
      }
      signal?.throwIfAborted();
      await link(temporary, output);
    } finally {
      await unlink(temporary);
    }
    return {
      status: "complete" as const,
      path: output,
      format,
      mimeType: formats[format].mime,
      width,
      height,
      inputBytes: bytes.length,
      outputBytes: outputBytes.length,
      sourcePreserved: policy.keepOriginal,
    };
  } finally {
    busy = false;
  }
}
