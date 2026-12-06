import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.js";
import "./audio-tool.css";
import { prepareVideoShare } from "./VideoShare.js";

type Result = { file: File; url: string };
type Reply =
  | { progress: number }
  | { error: string }
  | { buffer: ArrayBuffer; extension: string; mime: string };
const MAX_BYTES = 200_000_000;
const size = (bytes: number) =>
  bytes < 1000
    ? `${bytes} B`
    : bytes < 1e6
      ? `${(bytes / 1000).toFixed(1)} KB`
      : `${(bytes / 1e6).toFixed(1)} MB`;

export default function AudioTool({
  preparedVideo,
  onBack,
}: { preparedVideo?: string; onBack?: () => void } = {}) {
  const active = useRef<Worker | null>(null);
  const loading = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const [result, setResult] = useState<Result>();
  const [filename, setFilename] = useState("");
  const [progress, setProgress] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);

  function cleanup() {
    loading.current?.abort();
    loading.current = null;
    active.current?.terminate();
    active.current = null;
    if (timer.current) clearTimeout(timer.current);
  }

  useEffect(() => cleanup, []);
  useEffect(() => {
    if (!result) return;
    resultHeading.current?.focus({ preventScroll: true });
    return () => URL.revokeObjectURL(result.url);
  }, [result]);

  function extract(file?: File) {
    if (!file) return;
    cleanup();
    setResult(undefined);
    setError("");
    setFilename(file.name);
    setProgress(undefined);
    if (!file.size || file.size > MAX_BYTES) {
      setBusy(false);
      setError("Choose a nonempty video up to 200 MB.");
      return;
    }
    try {
      const worker = new Worker(
        new URL("./audio-extract.worker.ts", import.meta.url),
        { type: "module" },
      );
      active.current = worker;
      setBusy(true);
      const finish = () => {
        cleanup();
        setBusy(false);
      };
      const fail = () => {
        if (active.current !== worker) return;
        finish();
        setError(
          "Couldn’t finish reading this video. Try a shorter clip or a fresh copy.",
        );
      };
      worker.onerror = fail;
      worker.onmessageerror = fail;
      timer.current = setTimeout(fail, 60_000);
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (active.current !== worker) return;
        if ("progress" in data) {
          setProgress(data.progress);
          return;
        }
        finish();
        if ("error" in data) {
          setError(data.error);
          return;
        }
        const stem =
          file.name
            .replace(/\.[^.]+$/, "")
            .replace(/[\u0000-\u001f\u007f]/g, "")
            .slice(0, 100) || "video";
        const audio = new File(
          [data.buffer],
          `${stem}-audio.${data.extension}`,
          { type: data.mime },
        );
        setResult({ file: audio, url: URL.createObjectURL(audio) });
      };
      worker.postMessage(file);
    } catch {
      cleanup();
      setBusy(false);
      setError("Couldn’t start local audio extraction in this browser.");
    }
  }

  useEffect(() => {
    if (
      !preparedVideo ||
      !/^\/api\/video-jobs\/[a-f0-9]{48}$/.test(preparedVideo)
    )
      return;
    const controller = new AbortController();
    loading.current = controller;
    setBusy(true);
    setFilename("cropotter-video.mp4");
    void prepareVideoShare(
      preparedVideo + "/preview",
      AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
      MAX_BYTES,
    )
      .then((file) => {
        if (!controller.signal.aborted) extract(file);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setBusy(false);
        setError(
          "Couldn’t open that video. Go back to reopen it, or choose a saved copy.",
        );
      });
    return () => controller.abort();
  }, [preparedVideo]);

  const canShare = !!result && !!navigator.canShare?.({ files: [result.file] });
  return (
    <div className="site-shell audio-shell">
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
        <span className="header-purpose">YOUR AUDIO. READY TO GO.</span>
        <nav aria-label="Main navigation">
          {onBack ? (
            <button
              type="button"
              className="text-button tool-nav-accent"
              onClick={onBack}
            >
              <Icon name="left" size={15} /> Back to video
            </button>
          ) : (
            <a href="/" className="text-button tool-nav-accent">
              <Icon name="left" size={15} /> Labels
            </a>
          )}
        </nav>
      </header>
      <main className="app-workspace audio-workspace">
        <section className="audio-card" aria-labelledby="audio-title">
          <header className="audio-heading">
            <p>THE SOUNDTRACK CUT</p>
            <h1 id="audio-title">Video to Audio.</h1>
          </header>
          <div className="audio-body">
            <div
              className={`audio-stage${drag ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDrag(false);
                if (!busy) extract(event.dataTransfer.files[0]);
              }}
            >
              <svg
                className="audio-mark"
                viewBox="0 0 196 72"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1"
                  width="194"
                  height="70"
                  rx="13"
                  fill="none"
                  stroke="#7284b5"
                />
                <path
                  d="M19 36h13m8 0v-8m0 8v8m13-8v-14m0 14v14m13-14V15m0 21v21m13-21V25m0 11v11m13-11V11m0 25v25m13-25V20m0 16v16m13-16V26m0 10v10m13-10V16m0 20v20m13-20v-8m0 8v8m13-8h20"
                  fill="none"
                  stroke="#efaa86"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </svg>
              {busy ? (
                <div role="status">
                  <strong>Extracting audio…</strong>
                  <progress
                    aria-label="Audio extraction"
                    max="100"
                    value={progress}
                  />
                </div>
              ) : result ? (
                <div className="audio-ready">
                  <h2 ref={resultHeading} tabIndex={-1}>
                    Audio ready.
                  </h2>
                  <p className="audio-filename" title={result.file.name}>
                    {result.file.name} · {size(result.file.size)}
                  </p>
                  <audio
                    controls
                    preload="metadata"
                    src={result.url}
                    aria-label="Extracted audio preview"
                  />
                </div>
              ) : (
                <div>
                  <strong>Choose or drop a video</strong>
                  <p>MP4, MOV or WebM · Up to 200 MB</p>
                </div>
              )}
            </div>
            <aside className="audio-note">
              <span>01 / SOUND ONLY</span>
              <p>
                Pull the original soundtrack out of a video. No re-encoding and
                no upload.
              </p>
              <small>
                {busy ? filename : "AAC → M4A · Opus / Vorbis → WebM"}
              </small>
              <a
                className="audio-notice"
                href="/notices/mediabunny.txt"
                target="_blank"
                rel="noopener"
              >
                Open-source notice
              </a>
            </aside>
          </div>
          <footer className="audio-actions">
            {error && <p role="alert">{error}</p>}
            <input
              ref={input}
              type="file"
              accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                extract(file);
              }}
            />
            {busy ? (
              <button
                className="button secondary"
                onClick={() => {
                  cleanup();
                  setBusy(false);
                  setProgress(undefined);
                }}
              >
                Cancel
              </button>
            ) : (
              <>
                <button
                  className={`button ${result ? "secondary" : "primary"}`}
                  onClick={() => input.current?.click()}
                >
                  {result ? "Another video" : "Choose video"}
                </button>
                {result && (
                  <a
                    className="button primary"
                    href={result.url}
                    download={result.file.name}
                  >
                    Download audio
                  </a>
                )}
                {result && canShare && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      void navigator
                        .share({ files: [result.file] })
                        .catch((cause: unknown) => {
                          if (
                            !(
                              cause instanceof DOMException &&
                              cause.name === "AbortError"
                            )
                          )
                            setError(
                              "Sharing failed. Use Download audio instead.",
                            );
                        });
                    }}
                  >
                    Share
                  </button>
                )}
              </>
            )}
          </footer>
        </section>
      </main>
    </div>
  );
}
