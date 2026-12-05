import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.js";
import {
  checkByteLimit,
  checkDimensions,
  formats,
  makeImage,
  MAX_IMAGE_BYTES,
  sourceInfo,
  imageFitPolicy,
  type ImageFormat,
  type ImageSize,
} from "./lib/image-fit.js";
import "./image-fit.css";

type Preview = ImageSize & { url: string; bytes: number };
type Output = Preview & {
  filename: string;
  format: ImageFormat;
  unchanged?: boolean;
};
const sizeLabel = (bytes: number) => `${bytes.toLocaleString("en-US")} bytes`;

export function ImageFitTool() {
  const [file, setFile] = useState<File>();
  const [format, setFormat] = useState<ImageFormat>("jpeg");
  const [limited, setLimited] = useState(true);
  const [limit, setLimit] = useState("2");
  const [before, setBefore] = useState<Preview>();
  const [output, setOutput] = useState<Output>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const showingResult = busy || !!output;

  useEffect(() => {
    if (busy) resultTitle.current?.focus({ preventScroll: true });
    if (output) download.current?.focus({ preventScroll: true });
  }, [busy, output]);
  const work = useRef<AbortController | null>(null);

  useEffect(() => {
    document.title = "Fit to Size | CropOtter";
    return () => work.current?.abort();
  }, []);
  useEffect(
    () => () => {
      if (before) URL.revokeObjectURL(before.url);
    },
    [before],
  );
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url);
    },
    [output],
  );

  function resetResult() {
    work.current?.abort();
    work.current = null;
    setBusy(false);
    setOutput(undefined);
    setError("");
  }

  function select(next?: File) {
    resetResult();
    setBefore(undefined);
    setFile(undefined);
    if (!next) return;
    if (next.size === 0 || next.size > MAX_IMAGE_BYTES) {
      setError("Choose a photo between 1 byte and 25 MB.");
      if (input.current) input.current.value = "";
      return;
    }
    setFile(next);
  }

  async function convert() {
    if (!file || work.current) return;
    setOutput(undefined);
    setError("");
    let target: number | undefined;
    try {
      target = limited ? checkByteLimit(limit) : undefined;
    } catch (error) {
      setError((error as Error).message);
      return;
    }
    const controller = new AbortController();
    work.current = controller;
    setBusy(true);
    let url: string | undefined;
    try {
      const bytes = await file.arrayBuffer();
      controller.signal.throwIfAborted();
      const source = sourceInfo(bytes);
      checkDimensions(source);
      const policy = imageFitPolicy(
        { format: source.format, bytes: file.size },
        format,
        target,
      );
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => {
        throw new Error("This photo couldn’t be opened. Try another file.");
      });
      controller.signal.throwIfAborted();
      if (!before) {
        setBefore({
          url,
          bytes: file.size,
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        url = undefined; // Preview owns this URL after it is published.
      }
      if (policy.keepOriginal) {
        setOutput({
          url: URL.createObjectURL(file),
          bytes: file.size,
          width: image.naturalWidth,
          height: image.naturalHeight,
          format,
          filename: file.name,
          unchanged: true,
        });
        return;
      }
      let result;
      try {
        result = await makeImage(
          image,
          format,
          policy.limit,
          controller.signal,
        );
      } catch (error) {
        if (
          policy.noGrowth &&
          error instanceof Error &&
          error.message.startsWith("Couldn’t reach")
        ) {
          throw new Error(
            "Couldn’t convert without making the file bigger. Try another format or switch off the size limit.",
          );
        }
        throw error;
      }
      controller.signal.throwIfAborted();
      const stem =
        file.name
          .replace(/\.[^.]*$/, "")
          .replace(/[^a-zA-Z0-9._ -]+/g, "-")
          .slice(0, 100) || "photo";
      setOutput({
        url: URL.createObjectURL(result.blob),
        bytes: result.blob.size,
        width: result.width,
        height: result.height,
        format,
        filename: `${stem}-cropotter.${formats[format].extension}`,
      });
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : "The photo couldn’t be converted.",
        );
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (work.current === controller) {
        work.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <>
      <a className="skip-link" href="#image-fit">
        Skip to Fit to Size
      </a>
      <div className="site-shell image-fit-shell">
        <header className="site-header">
          <a href="/" className="brand" aria-label="CropOtter home">
            <img
              src="/brand/CropOtter-CO-icon.svg"
              width="36"
              height="36"
              alt=""
            />
            <span>CropOtter</span>
          </a>
          <span className="header-purpose">YOUR PHOTOS. READY TO GO.</span>
          <nav aria-label="Main navigation">
            <a href="/" className="text-button tool-nav-accent">
              ‹ Labels
            </a>
          </nav>
        </header>
        <main className="app-workspace image-fit-workspace">
          <section
            id="image-fit"
            className="image-fit-card"
            tabIndex={-1}
            aria-labelledby="image-fit-title"
          >
            {showingResult ? (
              <div
                className="image-fit-stage image-fit-review"
                aria-label="Photo comparison"
              >
                <div className="image-fit-heading">
                  <h1 id="image-fit-title" tabIndex={-1} ref={resultTitle}>
                    Fit to Size.
                  </h1>
                  <span className="eyebrow">
                    {output?.unchanged ? "ALREADY FITS" : "BEFORE & AFTER"}
                  </span>
                </div>
                {before ? (
                  <div className="image-fit-previews">
                    <figure>
                      <img src={before.url} alt="Original photo" />
                      <figcaption>
                        <strong>Original</strong>
                        <span>{sizeLabel(before.bytes)}</span>
                        <span>
                          {before.width} × {before.height}
                        </span>
                      </figcaption>
                    </figure>
                    {output && !output.unchanged && (
                      <figure>
                        <img src={output.url} alt="Converted photo" />
                        <figcaption>
                          <strong>{formats[output.format].label} copy</strong>
                          <span>{sizeLabel(output.bytes)}</span>
                          <span>
                            {output.width} × {output.height}
                          </span>
                        </figcaption>
                      </figure>
                    )}
                  </div>
                ) : (
                  <div
                    className="image-fit-preview-placeholder"
                    aria-hidden="true"
                  />
                )}
                <div className="image-fit-footer">
                  <p className="image-fit-result" role="status">
                    {busy
                      ? "Preparing your photo on this device…"
                      : output?.unchanged
                        ? "Already under the limit. No changes made."
                        : output && before
                          ? output.bytes === before.bytes
                            ? "Same file size. Original unchanged."
                            : `${sizeLabel(Math.abs(output.bytes - before.bytes))} ${output.bytes < before.bytes ? "smaller" : "larger"}. Original unchanged.`
                          : ""}
                  </p>
                  <div className="image-fit-actions">
                    <button
                      type="button"
                      className="button secondary"
                      onClick={resetResult}
                    >
                      {busy ? "Cancel" : "Edit settings"}
                    </button>
                    {output && (
                      <a
                        ref={download}
                        className="button primary"
                        href={output.url}
                        download={output.filename}
                      >
                        {output.unchanged
                          ? "Download original"
                          : `Download ${formats[output.format].label}`}
                        <Icon name="download" size={18} />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="image-fit-stage image-fit-controls">
                <div className="image-fit-heading">
                  <h1 id="image-fit-title">Fit to Size.</h1>
                  <p className="image-fit-tagline">
                    Compress or convert photos. Nothing is uploaded.
                  </p>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void convert();
                  }}
                >
                  <div
                    className="image-fit-pick"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (input.current) input.current.value = "";
                      select(event.dataTransfer.files[0]);
                    }}
                  >
                    <label htmlFor="image-fit-file">
                      Choose or drop a photo
                    </label>
                    <input
                      ref={input}
                      id="image-fit-file"
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      onChange={(event) =>
                        select(event.currentTarget.files?.[0])
                      }
                    />
                    {file && (
                      <span className="image-fit-filename" title={file.name}>
                        {file.name}
                      </span>
                    )}
                  </div>
                  <div className="image-fit-options">
                    <label className="image-fit-field">
                      Output format
                      <select
                        value={format}
                        onChange={(event) => {
                          resetResult();
                          setFormat(event.target.value as ImageFormat);
                        }}
                      >
                        {Object.entries(formats).map(([id, f]) => (
                          <option key={id} value={id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {limited && (
                      <label className="image-fit-field">
                        Maximum size (MB)
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.001"
                          min="0.001"
                          max="25"
                          value={limit}
                          onChange={(event) => {
                            resetResult();
                            setLimit(event.target.value);
                          }}
                          required
                        />
                      </label>
                    )}
                  </div>
                  <label className="image-fit-toggle">
                    <input
                      type="checkbox"
                      checked={limited}
                      onChange={(event) => {
                        resetResult();
                        setLimited(event.target.checked);
                      }}
                    />
                    Fit under a file limit
                  </label>
                  {error && (
                    <p role="alert" className="image-fit-error">
                      {error}
                    </p>
                  )}
                  <button
                    className="button primary image-fit-submit"
                    type="submit"
                    disabled={!file}
                  >
                    {limited ? "Make it fit" : "Convert photo"}{" "}
                    <Icon name="arrow" size={18} />
                  </button>
                </form>
              </div>
            )}
          </section>
        </main>
      </div>
    </>
  );
}
