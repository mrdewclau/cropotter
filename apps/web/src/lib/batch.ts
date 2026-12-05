import type { PDFDocument as PdfDocument } from "pdf-lib";
import type { PreparedDocument } from "../../../../packages/engine/src/types.js";

export const MAX_BATCH_FILES = 10;
export const MAX_BATCH_LABELS = 50;
export const MAX_BATCH_BYTES = 25 * 1024 * 1024;
export const MAX_BATCH_PREPARED_BYTES = 64 * 1024 * 1024;

export function validateBatch(files: readonly { size: number }[]) {
  if (files.length > MAX_BATCH_FILES)
    throw new Error("Choose up to 10 PDFs for one batch.");
  if (files.reduce((bytes, file) => bytes + file.size, 0) > MAX_BATCH_BYTES)
    throw new Error("Choose PDFs that total 25 MB or less.");
}

// Only CropOtter's prepared, pixel-only labels enter this function. Never
// concatenate uploaded PDF objects or bypass the per-document engine.
export async function combinePreparedLabels(
  documents: readonly PreparedDocument[],
  signal?: AbortSignal,
) {
  const count = documents.reduce((total, doc) => total + doc.labels.length, 0);
  if (!count || count > MAX_BATCH_LABELS)
    throw new Error("A batch must contain 1 to 50 formatted labels.");
  if (
    documents.reduce((total, doc) => total + doc.pdf.length, 0) >
    MAX_BATCH_PREPARED_BYTES
  )
    throw new Error(
      "The formatted batch is too large. Remove a file and try again.",
    );
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  for (const prepared of documents) {
    signal?.throwIfAborted();
    const document = await PDFDocument.load(prepared.pdf, {
      updateMetadata: false,
    });
    requireLabelPages(document, prepared.labels.length);
    for (const page of await output.copyPages(
      document,
      document.getPageIndices(),
    ))
      output.addPage(page);
  }
  signal?.throwIfAborted();
  return saveLabelPdf(output, "CropOtter 4 × 6 label batch");
}

function requireLabelPages(document: PdfDocument, count: number) {
  if (
    document.getPageCount() !== count ||
    document
      .getPages()
      .some(
        (page) =>
          page.getWidth() !== 288 ||
          page.getHeight() !== 432 ||
          page.getRotation().angle !== 0,
      )
  )
    throw new Error("A formatted label did not match the 4 × 6 output size.");
}

async function saveLabelPdf(output: PdfDocument, title: string) {
  const { PDFName } = await import("pdf-lib");
  output.setTitle(title);
  output.catalog.set(
    PDFName.of("ViewerPreferences"),
    output.context.obj({ PrintScaling: PDFName.of("None") }),
  );
  return output.save({ useObjectStreams: false });
}

// The page is copied from prepared output, not re-cropped or re-encoded.
export async function copyPreparedLabel(
  prepared: PreparedDocument,
  index: number,
  signal?: AbortSignal,
) {
  if (!Number.isInteger(index) || index < 0 || index >= prepared.labels.length)
    throw new Error("Choose a label from this PDF.");
  signal?.throwIfAborted();
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.load(prepared.pdf, {
    updateMetadata: false,
  });
  requireLabelPages(document, prepared.labels.length);
  signal?.throwIfAborted();
  const output = await PDFDocument.create();
  const [page] = await output.copyPages(document, [index]);
  output.addPage(page!);
  signal?.throwIfAborted();
  const bytes = await saveLabelPdf(output, "CropOtter 4 × 6 label");
  signal?.throwIfAborted();
  return bytes;
}
