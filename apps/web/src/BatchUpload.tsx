import { useEffect, useRef, useState } from "react";
import type {
  Analysis,
  PreparedDocument,
  Selection,
} from "../../../packages/engine/src/types.js";
import { PagePreview } from "./PagePreview.js";
import { CropEditor } from "./CropEditor.js";
import { getEngine } from "./lib/conversion.js";
import { bytesUrl } from "./lib/downloads.js";
import { labelPdfName, useLabelPdf } from "./lib/use-label-pdf.js";
import { assertPdfBytes, friendlyError, validateFile } from "./lib/input.js";
import {
  combinePreparedLabels,
  MAX_BATCH_LABELS,
  MAX_BATCH_PREPARED_BYTES,
} from "./lib/batch.js";

type Row = {
  id: number;
  file: File;
  prepared?: PreparedDocument;
  analysis?: Analysis;
  choices?: Selection[];
  error?: string;
  checked?: boolean;
};

export function BatchUpload({
  files,
  onClose,
}: {
  files: File[];
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    files.map((file, id) => ({ file, id })),
  );
  const [busy, setBusy] = useState("Checking your PDFs…");
  const [error, setError] = useState("");
  const [download, setDownload] = useState("");
  const [preview, setPreview] = useState<Row>();
  const [editor, setEditor] = useState<{
    row: Row;
    bytes: Uint8Array;
    analysis: Analysis;
  }>();
  const lifetime = useRef<AbortController | undefined>(undefined);
  const focus = useRef<HTMLHeadingElement>(null);
  const active = useRef(false);

  async function read(file: File, signal: AbortSignal) {
    validateFile(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    assertPdfBytes(bytes);
    return bytes;
  }

  async function prepare(
    row: Row,
    signal: AbortSignal,
    choices?: Selection[],
    source?: Uint8Array,
  ): Promise<Row> {
    try {
      const bytes = source ?? (await read(row.file, signal));
      const engine = await getEngine();
      signal.throwIfAborted();
      const result = await engine.prepare(bytes, choices, { signal });
      return {
        id: row.id,
        file: row.file,
        choices,
        prepared: result.prepared,
        analysis:
          result.status === "needs_review" ? result.analysis : undefined,
        error:
          result.status === "needs_review" &&
          result.analysis.pages.every((p) => p.status === "blank")
            ? "No label found in this PDF."
            : undefined,
      };
    } catch (reason) {
      signal.throwIfAborted();
      return { id: row.id, file: row.file, error: friendlyError(reason) };
    }
  }

  function cap(row: Row, siblings: Row[]) {
    if (!row.prepared) return row;
    const bytes = siblings.reduce(
      (sum, v) => sum + (v.prepared?.pdf.length ?? 0),
      row.prepared.pdf.length,
    );
    return bytes <= MAX_BATCH_PREPARED_BYTES
      ? row
      : {
          id: row.id,
          file: row.file,
          error:
            "This file would make the formatted batch too large. Remove it or try a smaller batch.",
        };
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    active.current = true;
    focus.current?.focus({ preventScroll: true });
    void (async () => {
      const completed: Row[] = [];
      try {
        for (const [id, file] of files.entries()) {
          const row = cap(
            await prepare({ id, file }, controller.signal),
            completed,
          );
          controller.signal.throwIfAborted();
          completed.push(row);
          setRows((old) => old.map((entry) => (entry.id === id ? row : entry)));
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(friendlyError(reason));
      } finally {
        if (!controller.signal.aborted) {
          active.current = false;
          setBusy("");
        }
      }
    })();
    return () => controller.abort();
  }, [files]);

  useEffect(
    () => () => {
      if (download) URL.revokeObjectURL(download);
    },
    [download],
  );

  function revise(next: Row[]) {
    setRows(next);
    setDownload("");
    setError("");
  }

  async function run(
    message: string,
    action: (signal: AbortSignal) => Promise<void>,
  ) {
    const signal = lifetime.current?.signal;
    if (!signal || active.current || signal.aborted) return;
    active.current = true;
    setBusy(message);
    setError("");
    try {
      await action(signal);
    } catch (reason) {
      if (!signal.aborted) setError(friendlyError(reason));
    } finally {
      if (!signal.aborted) {
        active.current = false;
        setBusy("");
      }
    }
  }

  const count = rows.reduce(
    (sum, row) => sum + (row.prepared?.labels.length ?? 0),
    0,
  );
  const blocked = rows.filter(
    (row) =>
      !row.prepared ||
      row.error ||
      (row.prepared.report.status === "needs_review" && !row.checked),
  ).length;
  const ready =
    !busy &&
    !editor &&
    !preview &&
    count > 0 &&
    count <= MAX_BATCH_LABELS &&
    !blocked;
  return (
    <section
      className="batch-workspace"
      aria-label="Batch labels"
      aria-busy={!!busy}
    >
      <div className="tool-heading">
        <span className="eyebrow">YOUR LABEL BATCH</span>
        <button className="text-button" onClick={onClose}>
          Start over
        </button>
      </div>
      <h1 tabIndex={-1} ref={focus}>
        One print job.
      </h1>
      <p className="batch-summary" role="status">
        {busy ||
          `${rows.length} ${rows.length === 1 ? "file" : "files"} · ${count} formatted ${count === 1 ? "label" : "labels"}${blocked ? ` · ${blocked} to check` : ""}`}
      </p>
      <ol className="batch-rows" aria-label="Files in print order">
        {rows.map((row) => (
          <li key={row.id} className="batch-row">
            <div>
              <strong className="batch-filename">{row.file.name}</strong>
              <span>
                {row.error ??
                  (row.prepared
                    ? `${row.prepared.labels.length} ${row.prepared.labels.length === 1 ? "label" : "labels"}${row.prepared.report.status === "needs_review" && !row.checked ? " · check the label" : " · ready"}`
                    : row.analysis
                      ? "Crop review needed"
                      : "Waiting…")}
              </span>
            </div>
            <div className="batch-row-actions">
              {!!row.prepared && !row.error && (
                <button
                  className="text-button"
                  disabled={!!busy}
                  onClick={() => setPreview(row)}
                  aria-label={`Preview labels for ${row.file.name}`}
                >
                  Preview labels
                </button>
              )}
              {!row.error && (row.prepared || row.analysis) && (
                <button
                  className="text-button"
                  disabled={!!busy}
                  onClick={() =>
                    void run("Opening crop review…", async (signal) => {
                      const bytes = await read(row.file, signal);
                      const engine = await getEngine();
                      const analysis =
                        row.analysis ??
                        (await engine.analyze(bytes, { signal }));
                      signal.throwIfAborted();
                      setEditor({ row, bytes, analysis });
                    })
                  }
                  aria-label={`Review crop for ${row.file.name}`}
                >
                  Review crop
                </button>
              )}
              <button
                className="text-button"
                disabled={!!busy}
                onClick={() =>
                  revise(rows.filter((entry) => entry.id !== row.id))
                }
                aria-label={`Remove ${row.file.name}`}
              >
                Remove
              </button>
            </div>
            {row.prepared?.report.status === "needs_review" && !row.error && (
              <label className="batch-ack">
                <input
                  type="checkbox"
                  disabled={!!busy}
                  checked={!!row.checked}
                  onChange={(e) =>
                    revise(
                      rows.map((entry) =>
                        entry.id === row.id
                          ? { ...entry, checked: e.target.checked }
                          : entry,
                      ),
                    )
                  }
                />
                I’ve checked every label and barcode in {row.file.name}.
              </label>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {count > MAX_BATCH_LABELS && (
        <p role="alert">Keep up to 50 labels in one print job.</p>
      )}
      <div className="batch-output">
        {download && ready ? (
          <a
            className="button primary"
            href={download}
            download="cropotter-batch-4x6.pdf"
          >
            Download batch PDF
          </a>
        ) : (
          <button
            className="button primary"
            disabled={!ready}
            onClick={() =>
              void run("Making your print file…", async (signal) => {
                const output = await combinePreparedLabels(
                  rows.map((row) => row.prepared!),
                  signal,
                );
                signal.throwIfAborted();
                setDownload(bytesUrl(output, "application/pdf"));
              })
            }
          >
            Prepare batch PDF
          </button>
        )}
        <span>One 4 × 6 PDF, in the order shown.</span>
      </div>
      {preview?.prepared && (
        <BatchPreview
          name={preview.file.name}
          prepared={preview.prepared}
          allowed={
            preview.prepared.report.status !== "needs_review" ||
            !!preview.checked
          }
          onClose={() => setPreview(undefined)}
        />
      )}
      {editor && (
        <CropEditor
          key={editor.row.id}
          source={editor.bytes}
          analysis={editor.analysis}
          selections={editor.row.choices}
          onClose={() => setEditor(undefined)}
          onApply={(choices) => {
            setEditor(undefined);
            void run("Applying your crop…", async (signal) => {
              const row = cap(
                await prepare(editor.row, signal, choices, editor.bytes),
                rows.filter((entry) => entry.id !== editor.row.id),
              );
              signal.throwIfAborted();
              revise(rows.map((entry) => (entry.id === row.id ? row : entry)));
            });
          }}
        />
      )}
    </section>
  );
}

function BatchPreview({
  name,
  prepared,
  allowed,
  onClose,
}: {
  name: string;
  prepared: PreparedDocument;
  allowed: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [failure, setFailure] = useState("");
  const [visiblePage, setVisiblePage] = useState<number>();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const count = prepared.labels.length;
  const pdf = useLabelPdf(prepared, index, allowed && !failure);
  return (
    <dialog
      ref={ref}
      className="crop-dialog batch-preview"
      aria-labelledby="batch-preview-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="tool-heading">
        <h2 id="batch-preview-title">Formatted labels</h2>
        <button className="text-button" onClick={onClose}>
          Close preview
        </button>
      </header>
      <p className="batch-filename">{name}</p>
      <div className="batch-preview-frame">
        {failure ? (
          <p role="alert">{failure}</p>
        ) : (
          <PagePreview
            source={prepared.pdf}
            pageIndex={index}
            width={288}
            height={432}
            onError={setFailure}
            onReady={setVisiblePage}
            label={`Formatted label ${index + 1}`}
          >
            {null}
          </PagePreview>
        )}
      </div>
      <div className="batch-preview-nav">
        <button
          className="text-button"
          disabled={index === 0}
          onClick={() => {
            setVisiblePage(undefined);
            setIndex(index - 1);
          }}
        >
          Previous label
        </button>
        <span aria-live="polite">
          {index + 1} / {count}
        </span>
        <button
          className="text-button"
          disabled={index >= count - 1}
          onClick={() => {
            setVisiblePage(undefined);
            setIndex(index + 1);
          }}
        >
          Next label
        </button>
      </div>
      <div className="batch-preview-download">
        {pdf?.href && visiblePage === index ? (
          <a
            className="button primary"
            href={pdf.href}
            download={labelPdfName(name, index)}
          >
            Download this label
          </a>
        ) : (
          <p className="batch-single-status" role="status">
            {!allowed
              ? "Confirm the crop review to download."
              : failure || pdf?.failed
                ? "This label couldn’t be exported."
                : "Preparing this label…"}
          </p>
        )}
      </div>
    </dialog>
  );
}
