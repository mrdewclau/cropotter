import { useCallback, useEffect, useRef, useState } from "react";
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
  type SourceImageFormat,
} from "./lib/image-fit.js";
import "./image-fit.css";

type Preview = ImageSize & { url: string; bytes: number };
type Source = Preview & {
  file: File;
  format: SourceImageFormat;
  image: HTMLImageElement;
};
type Output = Preview & {
  filename: string;
  format: ImageFormat;
  unchanged?: boolean;
  shareFile: File;
};
const clipboardImageTypes: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};
const sizeLabel = (bytes: number) => `${bytes.toLocaleString("en-US")} bytes`;

function FitMark({ ready }: { ready: boolean }) {
  return (
    <svg
      className="fit-mark"
      viewBox="0 0 280 120"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M24 20V9h13m206 0h13v11m0 80v11h-13m-206 0H24v-11"
        stroke="#e1a286"
        strokeWidth="2"
      />
      <g transform="rotate(-10 89 60)">
        <rect
          x="51"
          y="24"
          width="81"
          height="76"
          rx="6"
          fill="#fff9ea"
          stroke="#d1d8f0"
          strokeWidth="2"
        />
        <rect x="58" y="31" width="67" height="48" rx="3" fill="#dbe2f5" />
        <circle cx="106" cy="45" r="6" fill="#bb5939" />
        <path d="m60 75 20-22 16 14 11-9 17 17Z" fill="#6479ad" />
        <path d="M60 88h34" stroke="#7584a9" strokeWidth="2" />
      </g>
      <path
        d="M137 59h24m-8-7 8 7-8 7"
        stroke="#f2a168"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="rotate(8 192 61)">
        <rect
          x="169"
          y="40"
          width="59"
          height="49"
          rx="5"
          fill="#fff9ea"
          stroke="#d1d8f0"
          strokeWidth="2"
        />
        <rect x="175" y="46" width="47" height="29" rx="2" fill="#dbe2f5" />
        <path d="m176 73 14-15 10 9 8-6 13 12Z" fill="#6479ad" />
        <path d="M175 81h21" stroke="#7584a9" strokeWidth="2" />
      </g>
      <circle
        cx="219"
        cy="86"
        r="11"
        fill="#b74c2b"
        stroke="#fff9ea"
        strokeWidth="2"
      />
      <path
        d={ready ? "m214 86 4 4 6-8" : "M219 81v10m-5-5h10"}
        stroke="#fff9ea"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ImageFitTool() {
  const [file, setFile] = useState<File>();
  const [format, setFormat] = useState<ImageFormat>("jpeg");
  const [limited, setLimited] = useState(true);
  const [limit, setLimit] = useState("2");
  const [loaded, setLoaded] = useState<Source>();
  const before = loaded?.file === file ? loaded : undefined;
  const [output, setOutput] = useState<Output>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shareNotice, setShareNotice] = useState("");
  const sharing = useRef(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const selectionVersion = useRef(0);
  const download = useRef<HTMLAnchorElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const showingResult = busy || !!output;
  let currentCap: number | undefined;
  if (limited && before) {
    try {
      currentCap = checkByteLimit(limit);
    } catch {
      /* Invalid input never claims a fit. */
    }
  }
  const withinCap =
    !!before && currentCap !== undefined && before.bytes <= currentCap;
  const keepOriginal = withinCap && before.format === format;
  const capLabel =
    currentCap === undefined ? "" : `${currentCap / 1_000_000} MB`;

  let canShare = false;
  if (
    output &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function"
  ) {
    try {
      canShare = navigator.canShare({ files: [output.shareFile] });
    } catch {
      /* Download remains available. */
    }
  }
  useEffect(() => {
    if (busy) resultTitle.current?.focus({ preventScroll: true });
    if (output)
      (canShare ? shareButton : download).current?.focus({
        preventScroll: true,
      });
  }, [busy, output, canShare]);
  const work = useRef<AbortController | null>(null);

  useEffect(() => {
    document.title = "Fit to Size | CropOtter";
    return () => {
      selectionVersion.current++;
      work.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!file) return;
    let canceled = false;
    let url: string | undefined;
    (async () => {
      try {
        const info = sourceInfo(await file.arrayBuffer());
        if (canceled) return;
        checkDimensions(info);
        const source =
          info.format === "heic" && file.type !== "image/heic"
            ? new Blob([file], { type: "image/heic" })
            : file;
        url = URL.createObjectURL(source);
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => {
          throw new Error(
            info.format === "heic"
              ? "Can’t open this HEIC here. Try current Safari or a JPG copy."
              : "This photo couldn’t be opened. Try another file.",
          );
        });
        checkDimensions({
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        if (!canceled)
          setLoaded({
            file,
            format: info.format,
            image,
            url,
            bytes: file.size,
            width: image.naturalWidth,
            height: image.naturalHeight,
          });
      } catch (error) {
        if (url) {
          URL.revokeObjectURL(url);
          url = undefined;
        }
        if (!canceled)
          setError(
            error instanceof Error
              ? error.message
              : "This photo couldn’t be opened.",
          );
      }
    })();
    return () => {
      canceled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url);
    },
    [output],
  );

  const resetResult = useCallback(() => {
    work.current?.abort();
    work.current = null;
    setBusy(false);
    setOutput(undefined);
    setError("");
    setShareNotice("");
  }, []);

  async function shareOutput() {
    if (!output || !canShare || sharing.current) return;
    sharing.current = true;
    setShareNotice("");
    try {
      await navigator.share({ files: [output.shareFile] });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setShareNotice(
          "Couldn’t open the share menu. Download is still available.",
        );
    } finally {
      sharing.current = false;
    }
  }

  const select = useCallback(
    (next?: File) => {
      selectionVersion.current++;
      resetResult();
      setLoaded(undefined);
      setFile(undefined);
      if (!next) return;
      if (next.size === 0 || next.size > MAX_IMAGE_BYTES) {
        setError("Choose a photo between 1 byte and 25 MB.");
        if (input.current) input.current.value = "";
        return;
      }
      setFile(next);
    },
    [resetResult],
  );

  const selectPasted = useCallback(
    (blob: Blob, type: string) => {
      if (input.current) input.current.value = "";
      select(
        new File([blob], `pasted-photo.${clipboardImageTypes[type]}`, { type }),
      );
    },
    [select],
  );

  useEffect(() => {
    if (showingResult) return;
    function handlePaste(event: ClipboardEvent) {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          "textarea, input:not([type=file]), [contenteditable]:not([contenteditable=false])",
        )
      )
        return;
      const data = event.clipboardData;
      const photo =
        Array.from(data?.files ?? []).find((entry) =>
          Object.hasOwn(clipboardImageTypes, entry.type),
        ) ??
        Array.from(data?.items ?? [])
          .find(
            (entry) =>
              entry.kind === "file" &&
              Object.hasOwn(clipboardImageTypes, entry.type),
          )
          ?.getAsFile();
      if (!photo) return;
      event.preventDefault();
      selectPasted(photo, photo.type);
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [selectPasted, showingResult]);

  async function pastePhoto() {
    const request = ++selectionVersion.current;
    try {
      const read = navigator.clipboard?.read;
      if (!read) throw new Error("Clipboard unavailable");
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((entry) =>
          Object.hasOwn(clipboardImageTypes, entry),
        );
        if (!type) continue;
        const blob = await item.getType(type);
        if (request === selectionVersion.current) selectPasted(blob, type);
        return;
      }
      if (request === selectionVersion.current)
        setError(
          "Copy a JPG, PNG, WebP or HEIC image first, then paste it here.",
        );
    } catch {
      if (request === selectionVersion.current)
        setError(
          "Clipboard access wasn’t available. Try your browser’s Paste command, or choose the photo.",
        );
    }
  }

  async function convert() {
    if (!file || !before || work.current) return;
    selectionVersion.current++;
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
    try {
      const { image } = before;
      const policy = imageFitPolicy(
        { format: before.format, bytes: file.size },
        format,
        target,
      );
      if (policy.keepOriginal) {
        setOutput({
          url: URL.createObjectURL(file),
          bytes: file.size,
          width: image.naturalWidth,
          height: image.naturalHeight,
          format,
          filename: file.name,
          shareFile:
            file.type === formats[format].mime
              ? file
              : new File([file], file.name, {
                  type: formats[format].mime,
                  lastModified: file.lastModified,
                }),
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
      const filename = `${stem}-cropotter.${formats[format].extension}`;
      const shareFile = new File([result.blob], filename, {
        type: formats[format].mime,
      });
      setOutput({
        url: URL.createObjectURL(shareFile),
        bytes: result.blob.size,
        width: result.width,
        height: result.height,
        format,
        filename,
        shareFile,
      });
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : "The photo couldn’t be converted.",
        );
    } finally {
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
                  <div>
                    <p className="fit-kicker">CROPOTTER / PHOTO TOOLS</p>
                    <h1 id="image-fit-title" tabIndex={-1} ref={resultTitle}>
                      Fit to Size.
                    </h1>
                  </div>
                  <span className="fit-result-badge">
                    {busy
                      ? "PREPARING"
                      : output?.unchanged
                        ? "NO COMPRESSION NEEDED"
                        : "BEFORE & AFTER"}
                  </span>
                </div>
                {before ? (
                  <div className="image-fit-previews">
                    <figure>
                      <div className="fit-preview-frame">
                        <img src={before.url} alt="Original photo" />
                      </div>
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
                        <div className="fit-preview-frame">
                          <img src={output.url} alt="Converted photo" />
                        </div>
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
                  >
                    <FitMark ready={false} />
                  </div>
                )}
                <div className="image-fit-footer">
                  <p className="image-fit-result" role="status">
                    {shareNotice ||
                      (busy
                        ? "Preparing your photo on this device…"
                        : output?.unchanged
                          ? "No compression needed. Original kept unchanged."
                          : output && before
                            ? output.bytes === before.bytes
                              ? "Same file size. Original unchanged."
                              : `${sizeLabel(Math.abs(output.bytes - before.bytes))} ${output.bytes < before.bytes ? "smaller" : "larger"}. Original unchanged.`
                            : "")}
                  </p>
                  <div
                    className={`image-fit-actions${canShare ? " has-share" : ""}`}
                  >
                    <button
                      type="button"
                      className="button secondary"
                      onClick={resetResult}
                    >
                      {busy ? "Cancel" : "Edit settings"}
                    </button>
                    {output && canShare && (
                      <button
                        ref={shareButton}
                        type="button"
                        className="button primary image-fit-share"
                        onClick={() => void shareOutput()}
                      >
                        Save or Share <Icon name="share" size={18} />
                      </button>
                    )}
                    {output && (
                      <a
                        ref={download}
                        className={`button image-fit-download ${canShare ? "secondary" : "primary"}`}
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
                  <div>
                    <p className="fit-kicker">CROPOTTER / PHOTO TOOLS</p>
                    <h1 id="image-fit-title">Fit to Size.</h1>
                  </div>
                  <div className="fit-source-actions">
                    <p className="image-fit-tagline">
                      Shrink a file or switch its format.
                    </p>
                    <button
                      className="fit-paste-button"
                      type="button"
                      onClick={() => void pastePhoto()}
                    >
                      Paste photo
                    </button>
                  </div>
                </div>
                <form
                  className="fit-setup"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void convert();
                  }}
                >
                  <label
                    className={`image-fit-pick${before ? " has-photo" : ""}`}
                    htmlFor="image-fit-file"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (input.current) input.current.value = "";
                      select(event.dataTransfer.files[0]);
                    }}
                  >
                    {before ? (
                      <span className="fit-preview-frame fit-source-frame">
                        <img src={before.url} alt="Selected photo preview" />
                      </span>
                    ) : (
                      <FitMark ready={false} />
                    )}
                    <span className="fit-pick-copy">
                      <span className="fit-pick-type">
                        {before
                          ? "SOURCE LOADED"
                          : file && !error
                            ? "OPENING PHOTO"
                            : "01 / SOURCE PHOTO"}
                      </span>
                      <strong className="fit-pick-title" title={file?.name}>
                        {file ? file.name : "Choose or drop a photo"}
                      </strong>
                      <span className="fit-pick-detail">
                        {file
                          ? `${sizeLabel(file.size)} · Tap to replace`
                          : "JPG, PNG, WebP or HEIC · 25 MB max"}
                      </span>
                    </span>
                    <input
                      ref={input}
                      id="image-fit-file"
                      type="file"
                      aria-label="Choose or drop a photo"
                      accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
                      onChange={(event) =>
                        select(event.currentTarget.files?.[0])
                      }
                    />
                  </label>
                  <div className="fit-settings">
                    <div className="fit-settings-heading">
                      <span className="fit-kicker">02 / OUTPUT</span>
                      <span className="fit-local">
                        <Icon name="shield" size={14} /> On-device
                      </span>
                    </div>
                    <div className="fit-option-group">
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
                      {withinCap && !error ? (
                        <div className="fit-cap-notice" aria-live="polite">
                          <Icon name="check" size={16} />
                          <span>
                            <strong>
                              {keepOriginal
                                ? "No compression needed"
                                : "Original is within your limit"}
                            </strong>
                            <small>
                              {sizeLabel(before.bytes)} · {capLabel} limit
                              {keepOriginal ? "" : " · Format will change"}
                            </small>
                          </span>
                        </div>
                      ) : (
                        <p className="fit-mode-note">
                          {limited
                            ? "The copy won’t be larger than your original."
                            : "Convert formats without a size limit. The copy may be larger."}
                        </p>
                      )}
                      {error && (
                        <p role="alert" className="image-fit-error">
                          {error}
                        </p>
                      )}
                    </div>
                    <button
                      className="button primary image-fit-submit"
                      type="submit"
                      disabled={!before}
                    >
                      {keepOriginal
                        ? "Use original"
                        : limited
                          ? "Make it fit"
                          : "Convert photo"}{" "}
                      <Icon name="arrow" size={18} />
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </main>
      </div>
    </>
  );
}
