import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.js";
import { MAX_IMAGE_BYTES } from "./lib/image-fit.js";
import {
  makePhotoPdf,
  MAX_PHOTOS,
  MAX_PHOTO_BATCH_BYTES,
  preparePhoto,
  type PreparedPhoto,
} from "./lib/photos-pdf.js";
import "./photos-pdf.css";

type Photo = PreparedPhoto & {
  id: number;
  name: string;
  originalSize: number;
  url: string;
};
type Output = { file: File; url: string };

export function PhotosPdfTool() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [output, setOutput] = useState<Output>();
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());
  const work = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const shareLock = useRef(false);
  const current = photos[selected];

  function makeUrl(blob: Blob) {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  }
  function dropUrl(url: string) {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  }
  function clearOutput() {
    if (output) dropUrl(output.url);
    setOutput(undefined);
  }
  useEffect(() => {
    document.title = "Photos to PDF | CropOtter";
    const owned = urls.current;
    return () => {
      work.current?.abort();
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  async function add(files: File[]) {
    if (!files.length || work.current) return;
    const currentBytes = photos.reduce(
      (sum, photo) => sum + photo.originalSize,
      0,
    );
    if (
      files.length > MAX_PHOTOS - photos.length ||
      files.reduce((sum, file) => sum + file.size, currentBytes) >
        MAX_PHOTO_BATCH_BYTES
    ) {
      setError("Choose up to 12 photos totaling 100 MB or less.");
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    work.current = controller;
    setBusy(true);
    setError("");
    const accepted: Photo[] = [];
    const rejected: string[] = [];
    try {
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted();
        setStatus(`Opening photo ${index + 1} of ${files.length}…`);
        try {
          if (!file.size || file.size > MAX_IMAGE_BYTES)
            throw new Error("Choose a nonempty photo up to 25 MB.");
          const photo = await preparePhoto(file, signal);
          signal.throwIfAborted();
          accepted.push({
            ...photo,
            name: file.name,
            id: nextId.current++,
            originalSize: file.size,
            url: makeUrl(photo.blob),
          });
        } catch (problem) {
          signal.throwIfAborted();
          rejected.push(
            problem instanceof Error
              ? problem.message
              : "Can’t open this photo.",
          );
        }
      }
      signal.throwIfAborted();
      if (accepted.length) {
        clearOutput();
        setPhotos([...photos, ...accepted]);
        if (!photos.length) setSelected(0);
      }
      setStatus(
        accepted.length
          ? `${photos.length + accepted.length} ${photos.length + accepted.length === 1 ? "page" : "pages"} ready to arrange.`
          : "",
      );
      if (rejected.length)
        setError(
          `${rejected.length} ${rejected.length === 1 ? "photo" : "photos"} not added. ${rejected[0]}`,
        );
    } catch {
      for (const photo of accepted) dropUrl(photo.url);
      if (!signal.aborted) setError("Couldn’t open these photos.");
    } finally {
      if (!signal.aborted) {
        work.current = null;
        setBusy(false);
      }
    }
  }

  function move(delta: -1 | 1) {
    const destination = selected + delta;
    const photo = photos[selected];
    if (!photo || !photos[destination] || work.current) return;
    clearOutput();
    const next = [...photos];
    next.splice(selected, 1);
    next.splice(destination, 0, photo);
    setPhotos(next);
    setSelected(destination);
    setStatus(`Moved to page ${destination + 1}.`);
    setError("");
  }

  function remove() {
    if (!current || work.current) return;
    clearOutput();
    dropUrl(current.url);
    setPhotos(photos.filter((photo) => photo.id !== current.id));
    setSelected(Math.min(selected, Math.max(0, photos.length - 2)));
    setStatus("Photo removed.");
    setError("");
  }

  async function build() {
    if (!photos.length || work.current) return;
    const controller = new AbortController();
    work.current = controller;
    setBusy(true);
    setStatus("Making your PDF…");
    setError("");
    try {
      const bytes = await makePhotoPdf(photos, controller.signal);
      const file = new File([new Uint8Array(bytes)], "cropotter-photos.pdf", {
        type: "application/pdf",
      });
      setOutput({ file, url: makeUrl(file) });
      setStatus(
        `PDF ready · ${photos.length} ${photos.length === 1 ? "page" : "pages"}.`,
      );
    } catch {
      if (!controller.signal.aborted) {
        setStatus("");
        setError("Couldn’t make the PDF. Try a smaller batch.");
      }
    } finally {
      if (!controller.signal.aborted) {
        work.current = null;
        setBusy(false);
      }
    }
  }

  const canShare = !!output && !!navigator.canShare?.({ files: [output.file] });
  async function share() {
    if (!output || !canShare || shareLock.current) return;
    shareLock.current = true;
    try {
      await navigator.share({ files: [output.file] });
    } catch (problem) {
      if (!(problem instanceof DOMException && problem.name === "AbortError"))
        setError("Couldn’t open sharing. Download is still available.");
    } finally {
      shareLock.current = false;
    }
  }

  return (
    <>
      <a className="skip-link" href="#photos-pdf">
        Skip to Photos to PDF
      </a>
      <div className="site-shell photos-pdf-shell">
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
          <span className="header-purpose">YOUR PHOTOS. IN ORDER.</span>
          <nav aria-label="Main navigation">
            <a href="/" className="text-button tool-nav-accent">
              ‹ Labels
            </a>
          </nav>
        </header>
        <main className="app-workspace photos-pdf-workspace">
          <section
            id="photos-pdf"
            tabIndex={-1}
            className="photos-pdf-card"
            aria-labelledby="photos-pdf-title"
          >
            <header className="photos-pdf-heading">
              <div>
                <p className="photos-pdf-kicker">CROPOTTER / PHOTO TOOLS</p>
                <h1 id="photos-pdf-title">Photos to PDF.</h1>
              </div>
              <span className="photos-pdf-private">ON-DEVICE · NO UPLOAD</span>
            </header>
            <div className="photos-pdf-body">
              <div
                className={`photos-pdf-preview${dragging ? " photos-pdf-drag" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  if (!busy) setDragging(true);
                }}
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null,
                    )
                  )
                    setDragging(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  void add(Array.from(event.dataTransfer.files));
                }}
              >
                {current ? (
                  <img alt="Selected page preview" src={current.url} />
                ) : (
                  <div className="photos-pdf-empty">
                    <svg aria-hidden="true" viewBox="0 0 180 130" fill="none">
                      <rect
                        x="32"
                        y="20"
                        width="85"
                        height="91"
                        rx="6"
                        transform="rotate(-12 32 20)"
                        fill="#9eaed8"
                      />
                      <rect
                        x="56"
                        y="11"
                        width="87"
                        height="106"
                        rx="7"
                        fill="#fcf8ee"
                      />
                      <rect
                        x="67"
                        y="23"
                        width="65"
                        height="65"
                        rx="3"
                        fill="#d8e2ff"
                      />
                      <circle cx="112" cy="41" r="7" fill="#b94f2e" />
                      <path
                        d="M67 77 86 55 99 69 110 61 132 78v10H67z"
                        fill="#677db2"
                      />
                      <path
                        d="M68 101h37"
                        stroke="#243a79"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      <rect
                        x="123"
                        y="92"
                        width="43"
                        height="23"
                        rx="3"
                        fill="#a13e25"
                      />
                      <text
                        x="144.5"
                        y="108"
                        fill="#fff8ea"
                        fontSize="12"
                        textAnchor="middle"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        PDF
                      </text>
                    </svg>
                    <span>One photo per page.</span>
                  </div>
                )}
              </div>
              <div className="photos-pdf-order">
                {current ? (
                  <>
                    <p className="photos-pdf-page">
                      Page {selected + 1} of {photos.length}
                    </p>
                    <p className="photos-pdf-name" title={current.name}>
                      {current.name}
                    </p>
                    <div
                      className="photos-pdf-actions"
                      role="group"
                      aria-label="Preview pages"
                    >
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setSelected(selected - 1)}
                        disabled={busy || selected === 0}
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setSelected(selected + 1)}
                        disabled={busy || selected === photos.length - 1}
                      >
                        Next
                      </button>
                    </div>
                    <div
                      className="photos-pdf-actions"
                      role="group"
                      aria-label="Reorder pages"
                    >
                      <button
                        type="button"
                        className="button secondary"
                        aria-label="Move earlier"
                        onClick={() => move(-1)}
                        disabled={busy || selected === 0}
                      >
                        Earlier
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        aria-label="Move later"
                        onClick={() => move(1)}
                        disabled={busy || selected === photos.length - 1}
                      >
                        Later
                      </button>
                    </div>
                    <button
                      type="button"
                      className="text-button photos-pdf-remove"
                      disabled={busy}
                      onClick={remove}
                    >
                      Remove photo
                    </button>
                  </>
                ) : (
                  <p className="photos-pdf-intro">
                    Combine photos, scans, or receipts into one PDF. Pages keep
                    their original shape, with nothing cropped.
                  </p>
                )}
              </div>
            </div>
            <div className="photos-pdf-footer">
              <div className="photos-pdf-message">
                <p role="status">
                  {status || "JPG, PNG, WebP, or HEIC* · up to 12 photos"}
                </p>
                {error ? (
                  <p role="alert">{error}</p>
                ) : !photos.length && !busy ? (
                  <p className="photos-pdf-format">
                    *HEIC where your browser supports it.
                  </p>
                ) : null}
              </div>
              <div className="photos-pdf-export">
                <input
                  ref={input}
                  type="file"
                  aria-label="Choose photos"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/heic,.heic,.heif"
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    void add(files);
                  }}
                />
                <button
                  type="button"
                  className={`button ${photos.length ? "secondary" : "primary"}`}
                  disabled={busy || photos.length >= MAX_PHOTOS}
                  onClick={() => input.current?.click()}
                >
                  {photos.length ? "Add photos" : "Choose photos"}
                </button>
                {output ? (
                  <>
                    {canShare && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => void share()}
                      >
                        Save or Share
                      </button>
                    )}
                    <a
                      className="button primary"
                      href={output.url}
                      download={output.file.name}
                    >
                      <Icon name="download" size={16} /> Download PDF
                    </a>
                  </>
                ) : photos.length ? (
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy}
                    onClick={() => void build()}
                  >
                    Make PDF
                  </button>
                ) : null}
              </div>
            </div>
          </section>
        </main>
      </div>
    </>
  );
}
