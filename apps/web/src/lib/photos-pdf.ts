import { PDFDocument } from "pdf-lib";
import { checkDimensions, makeImage, sourceInfo } from "./image-fit.js";

export const MAX_PHOTOS = 12;
export const MAX_PHOTO_BATCH_BYTES = 100_000_000;
export const MAX_PDF_IMAGE_BYTES = 3_000_000;

export type PreparedPhoto = { blob: Blob; width: number; height: number };

export async function preparePhoto(
  file: File,
  signal: AbortSignal,
): Promise<PreparedPhoto> {
  const info = sourceInfo(await file.arrayBuffer());
  signal.throwIfAborted();
  checkDimensions(info);
  const source =
    info.format === "heic" && file.type !== "image/heic"
      ? new Blob([file], { type: "image/heic" })
      : file;
  const url = URL.createObjectURL(source);
  const image = new Image();
  try {
    image.src = url;
    await image.decode().catch(() => {
      throw new Error(
        info.format === "heic"
          ? "Can’t open this HEIC here. Try current Safari or a JPG copy."
          : "This photo couldn’t be opened.",
      );
    });
    return await makeImage(image, "jpeg", MAX_PDF_IMAGE_BYTES, signal);
  } finally {
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export async function makePhotoPdf(
  photos: readonly PreparedPhoto[],
  signal: AbortSignal,
) {
  if (photos.length < 1 || photos.length > MAX_PHOTOS)
    throw new Error("Choose 1 to 12 photos.");
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle("Photos");
  for (const photo of photos) {
    signal.throwIfAborted();
    const image = await doc.embedJpg(await photo.blob.arrayBuffer());
    // Keep each photo's shape (including long receipts) without trimming or
    // shrinking it into an arbitrary sheet shape. Bound the longest page side.
    const scale = Math.min(0.75, 1008 / Math.max(image.width, image.height));
    const size: [number, number] = [image.width * scale, image.height * scale];
    doc.addPage(size).drawImage(image, {
      x: 0,
      y: 0,
      width: size[0],
      height: size[1],
    });
  }
  signal.throwIfAborted();
  const result = await doc.save();
  signal.throwIfAborted();
  return result;
}
