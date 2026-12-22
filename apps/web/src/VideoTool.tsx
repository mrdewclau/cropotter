import { VideoShare } from "./VideoShare";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Icon } from "./Icon.js";
import {
  retryDelaySeconds,
  videoUrlFromPaste,
  waitForVideo,
} from "./video-recovery.js";

const SOURCES = ["YouTube", "Instagram", "Facebook", "TikTok", "X"];
const PHASES = ["checking", "fetching", "preparing"] as const;
const PHASE_COPY = {
  checking: [
    "Checking the link…",
    "Making sure this is a supported public video.",
  ],
  fetching: [
    "Fetching the video…",
    "Getting the picture and sound from the source.",
  ],
  preparing: [
    "Preparing playback…",
    "Getting the video ready to watch right here.",
  ],
};
const PHASE_LABELS = ["Check link", "Fetch video", "Prepare playback"];
type Phase = (typeof PHASES)[number];
type Result = {
  kind: "idle" | "working" | "ready" | "error";
  message?: string;
  href?: string;
  phase?: Phase;
  encodedPercent?: number;
  reconnecting?: boolean;
  job?: string;
  animation?: boolean;
  gif?: boolean;
};

function VideoProgress({
  phase,
  encodedPercent,
  reconnecting,
  onCancel,
  cancelButton,
}: {
  phase: Phase;
  encodedPercent?: number;
  reconnecting?: boolean;
  onCancel: () => void;
  cancelButton: React.Ref<HTMLButtonElement>;
}) {
  const step = PHASES.indexOf(phase);
  const [title, detail] = PHASE_COPY[phase];
  const isEncoding = phase === "preparing" && encodedPercent !== undefined;
  return (
    <section
      className="video-studio"
      data-phase={phase}
      aria-label="Video preparation"
    >
      <header className="video-studio-header">
        <div className="video-studio-mark">
          <span className="video-studio-lamp" aria-hidden="true" />
          <span>VIDEO IN PROGRESS</span>
        </div>
        <button
          ref={cancelButton}
          className="video-studio-cancel"
          type="button"
          onClick={onCancel}
        >
          Cancel
        </button>
      </header>
      <div className="video-studio-body">
        <svg
          className="video-studio-art"
          viewBox="0 0 360 180"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <pattern
              id="studio-grid"
              width="18"
              height="18"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M18 0H0v18"
                fill="none"
                stroke="#344873"
                strokeWidth="1"
              />
            </pattern>
            <pattern
              id="studio-stock"
              y="40"
              width="64"
              height="100"
              patternUnits="userSpaceOnUse"
            >
              <path d="M0 0h64v100H0z" fill="#182442" />
              <path
                d="M7 20h50v60H7z"
                fill="#314675"
                stroke="#687ba8"
                strokeWidth="1"
              />
              <path
                d="M9 10h9m9 0h9m9 0h9M9 90h9m9 0h9m9 0h9"
                stroke="#a9badf"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path d="m25 36 19 14-19 14z" fill="#a9badf" />
            </pattern>
            <clipPath id="studio-window">
              <rect x="72" y="43" width="216" height="94" rx="3" />
            </clipPath>
          </defs>
          <rect
            x="7"
            y="8"
            width="346"
            height="164"
            rx="8"
            fill="url(#studio-grid)"
          />
          <path
            d="M17 40V19h21m284 0h21v21M17 140v21h21m284 0h21v-21"
            fill="none"
            stroke="#6681b7"
            strokeWidth="2"
          />
          <path d="M23 90h38m238 0h38" stroke="#6681b7" strokeDasharray="3 5" />
          <g clipPath="url(#studio-window)">
            <rect
              className="video-studio-stock"
              x="8"
              y="40"
              width="384"
              height="100"
              fill="url(#studio-stock)"
            />
            <path
              className="video-studio-scan"
              d="M94 44v92"
              stroke="#ffad87"
              strokeWidth="3"
            />
          </g>
          <path
            d="M127 58V37h21m64 0h21v21m-106 64v21h21m64 0h21v-21"
            fill="none"
            stroke="#ffad87"
            strokeWidth="2"
          />
          <g className="video-studio-play">
            <rect x="139" y="50" width="82" height="80" rx="7" fill="#ef966c" />
            <path d="m172 72 27 18-27 18z" fill="#172441" />
          </g>
        </svg>
        <div className="video-studio-copy">
          <div role="status" aria-atomic="true">
            <h2>
              {reconnecting
                ? "Reconnecting…"
                : isEncoding
                  ? "Optimizing for playback…"
                  : title}
            </h2>
            <p>
              {reconnecting
                ? "Keeping your place in the same video job."
                : isEncoding
                  ? "Converting to an MP4 your browser can play."
                  : detail}
            </p>
          </div>
          {phase === "preparing" && (
            <div className="video-encode-meter">
              <progress
                max={100}
                value={encodedPercent}
                aria-label="Video conversion progress"
              />
              <span aria-hidden="true">
                {isEncoding
                  ? `${encodedPercent}% converted`
                  : "Checking picture and sound"}
              </span>
            </div>
          )}
        </div>
      </div>
      <ol className="video-studio-steps" aria-label="Preparation stages">
        {PHASE_LABELS.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? "step" : undefined}
            data-complete={index < step}
          >
            <span aria-hidden="true">
              {index < step ? "✓" : `0${index + 1}`}
            </span>
            {label}
            {index < step && (
              <span className="video-studio-sr"> (complete)</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const AudioTool = lazy(() => import("./AudioTool.js"));

export function VideoTool() {
  const [audioJob, setAudioJob] = useState<string>();
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const request = useRef<AbortController | null>(null);
  const activeJob = useRef<string | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const submittedUrl = useRef("");
  const cancelButton = useRef<HTMLButtonElement>(null);
  const readyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (result.kind === "working") cancelButton.current?.focus();
    if (result.kind === "ready") readyButton.current?.focus();
    if (result.kind === "error" || (result.kind === "idle" && result.message))
      field.current?.focus();
  }, [result.kind, result.message]);
  const [playbackError, setPlaybackError] = useState(false);
  const [previewExpired, setPreviewExpired] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [retrySeconds, setRetrySeconds] = useState(0);

  useEffect(() => {
    if (!retryUntil) return;
    const refresh = () => {
      const remaining = Math.max(
        0,
        Math.ceil((retryUntil - Date.now()) / 1000),
      );
      setRetrySeconds(remaining);
      if (!remaining) setRetryUntil(0);
    };
    refresh();
    const interval = window.setInterval(refresh, 250);
    return () => window.clearInterval(interval);
  }, [retryUntil]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [details, setDetails] = useState<"help" | "privacy">("help");

  useEffect(() => {
    document.title = "Video Downloader | CropOtter";
    return () => {
      request.current?.abort();
      if (activeJob.current)
        void fetch(activeJob.current, {
          method: "DELETE",
          keepalive: true,
        }).catch(() => undefined);
    };
  }, []);

  async function checkPreview(job: string) {
    try {
      const status = await fetch(job, {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (status.status === 404 && activeJob.current === job)
        setPreviewExpired(true);
    } catch {
      // Unreachable is not the same as expired.
    }
  }

  useEffect(() => {
    const job = result.job;
    if (!job) return;
    const renew = () => {
      if (
        player.current &&
        !player.current.paused &&
        !player.current.ended &&
        document.visibilityState === "visible"
      )
        void fetch(job + "/lease", { method: "POST" }).catch(() => undefined);
    };
    player.current?.addEventListener("play", renew);
    const checkVisible = () => {
      if (document.visibilityState === "visible") void checkPreview(job);
    };
    const interval = window.setInterval(renew, 35_000);
    const expiryCheck = window.setInterval(checkVisible, 12_000);
    document.addEventListener("visibilitychange", checkVisible);
    const video = player.current;
    return () => {
      window.clearInterval(interval);
      window.clearInterval(expiryCheck);
      document.removeEventListener("visibilitychange", checkVisible);
      video?.removeEventListener("play", renew);
    };
  }, [result.job]);

  function releasePreview(job?: string) {
    if (!job) return Promise.resolve();
    if (activeJob.current === job) activeJob.current = null;
    return fetch(job, {
      method: "DELETE",
      keepalive: true,
      signal: AbortSignal.timeout(2500),
    }).then(
      () => undefined,
      () => undefined,
    );
  }

  function clearPreview() {
    void releasePreview(result.job);
    setPlaybackError(false);
    setPreviewExpired(false);
    setResult({ kind: "idle" });
    submittedUrl.current = "";
    if (field.current) field.current.value = "";
    requestAnimationFrame(() => field.current?.focus());
  }

  function showDetails(section: "help" | "privacy") {
    setDetails(section);
    dialog.current?.showModal();
  }

  function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pasted = String(
      new FormData(event.currentTarget).get("url") ?? "",
    ).trim();
    void openVideo(pasted);
  }

  async function openVideo(pasted: string) {
    if (request.current || Date.now() < retryUntil) return;
    let url: string;
    try {
      url = videoUrlFromPaste(pasted);
    } catch (error) {
      setResult({ kind: "error", message: (error as Error).message });
      return;
    }
    submittedUrl.current = url;
    const controller = new AbortController();
    request.current = controller;
    const previousJob = result.job;
    setPlaybackError(false);
    setPreviewExpired(false);
    setResult({ kind: "working", phase: "checking" });
    let job: string | undefined;
    let completed = false;
    try {
      await releasePreview(previousJob);
      const response = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      const initial = await response.json().catch(() => ({}));
      if (response.status === 429) {
        const seconds = retryDelaySeconds(response.headers.get("Retry-After"));
        setRetrySeconds(seconds);
        setRetryUntil(Date.now() + seconds * 1000);
        throw new Error(
          "CropOtter is preparing another video. Your link is still here.",
        );
      }
      if (
        !response.ok ||
        typeof initial.id !== "string" ||
        !/^[a-f0-9]{48}$/.test(initial.id)
      )
        throw new Error(
          typeof initial.message === "string"
            ? initial.message
            : "Couldn't download this video.",
        );

      job = "/api/video-jobs/" + initial.id;
      activeJob.current = job;
      const deadline = Date.now() + 155_000;
      let failures = 0;
      let animation = false;
      let gif = false;
      for (;;) {
        controller.signal.throwIfAborted();
        const remaining = deadline - Date.now();
        if (remaining <= 0)
          throw new Error(
            failures
              ? "Couldn’t reconnect before this video job timed out. Your link is still here."
              : "This video took too long. Try a shorter public video.",
          );
        let status: Response | undefined;
        try {
          status = await fetch(job, {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(Math.min(6000, remaining)),
            ]),
            cache: "no-store",
          });
        } catch {
          controller.signal.throwIfAborted();
        }
        if (!status || [408, 429, 500, 502, 503, 504].includes(status.status)) {
          failures++;
          setResult((previous) =>
            previous.kind === "working" && !previous.reconnecting
              ? { ...previous, reconnecting: true }
              : previous,
          );
          const delay = Math.min(8000, 1200 * 2 ** Math.min(3, failures - 1));
          if (Date.now() < deadline)
            await waitForVideo(
              Math.min(delay, deadline - Date.now()),
              controller.signal,
            );
          continue;
        }

        failures = 0;
        const ticket = await status.json().catch(() => ({}));
        if (status.ok && ticket.state === "ready") {
          animation = ticket.animation === true;
          gif = animation && ticket.gif === true;
          break;
        }
        if (!status.ok || ticket.state !== "preparing")
          throw new Error(
            typeof ticket.message === "string"
              ? ticket.message
              : "Couldn't download this video.",
          );

        const phase = PHASES.find((p) => p === ticket.phase);
        const percent = ticket.encodedPercent;
        const encodedPercent =
          phase === "preparing" &&
          Number.isInteger(percent) &&
          percent >= 0 &&
          percent <= 99
            ? Number(percent)
            : undefined;
        setResult((previous) =>
          previous.kind === "working" &&
          (previous.reconnecting ||
            (phase &&
              (previous.phase !== phase ||
                previous.encodedPercent !== encodedPercent)))
            ? {
                kind: "working",
                phase: phase ?? previous.phase,
                encodedPercent,
              }
            : previous,
        );
        await waitForVideo(1200, controller.signal);
      }
      controller.signal.throwIfAborted();
      completed = true;
      setResult({
        kind: "ready",
        message: gif
          ? "GIF ready to download."
          : animation
            ? "GIF export unavailable. The MP4 is ready."
            : "Video ready to watch.",
        animation,
        gif,
        href: job + "/file",
        job,
      });
    } catch (error) {
      setResult({
        kind: controller.signal.aborted ? "idle" : "error",
        message: controller.signal.aborted
          ? "Canceled."
          : error instanceof Error
            ? error.message
            : "Couldn't download this video.",
      });
    } finally {
      if (!completed) void releasePreview(job);
      request.current = null;
    }
  }

  if (audioJob)
    return (
      <Suspense fallback={<p role="status">Opening Audio…</p>}>
        <AudioTool
          preparedVideo={audioJob}
          onBack={() => setAudioJob(undefined)}
        />
      </Suspense>
    );

  return (
    <>
      <a className="skip-link" href="#video-tool">
        Skip to video downloader
      </a>
      <div className="site-shell video-shell">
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
          <span className="header-purpose">YOUR VIDEOS. READY TO GO.</span>
          <nav aria-label="Main navigation">
            <a href="/" className="text-button tool-nav-accent video-back">
              <Icon name="left" size={15} />
              <span>
                <span className="video-back-long">Back to </span>Labels
              </span>
            </a>
            <button className="text-button" onClick={() => showDetails("help")}>
              Help
            </button>
            <button
              className="text-button"
              onClick={() => showDetails("privacy")}
            >
              Privacy
            </button>
          </nav>
        </header>
        <main className="app-workspace">
          <section
            id="video-tool"
            className="converter has-intake"
            tabIndex={-1}
            aria-label="Video downloader"
          >
            {result.kind === "working" ? (
              <VideoProgress
                phase={result.phase ?? "checking"}
                encodedPercent={result.encodedPercent}
                reconnecting={result.reconnecting}
                onCancel={() => request.current?.abort()}
                cancelButton={cancelButton}
              />
            ) : (
              <div
                className={`intake-layout video-layout${result.kind === "ready" ? " video-layout-ready" : ""}`}
              >
                <section
                  className="intake-input video-input"
                  aria-labelledby="video-title"
                >
                  <div className="tool-heading">
                    <span className="eyebrow">YOUR VIDEO DOWNLOADER</span>
                    <span className="video-beta">BETA</span>
                  </div>
                  <h1 id="video-title">LET’S SAVE THAT VIDEO.</h1>
                  <p className="tool-intro">
                    Paste a public link. Watch here or save an MP4.
                  </p>
                  <div className="video-form-frame">
                    <form className="link-form video-form" onSubmit={download}>
                      <label htmlFor="video-url">Video link</label>
                      <input
                        ref={field}
                        id="video-url"
                        name="url"
                        defaultValue={submittedUrl.current}
                        type="text"
                        required
                        maxLength={4096}
                        inputMode="url"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://…"
                        aria-describedby="video-limits"
                      />
                      <ul
                        className="video-sources"
                        aria-label="Supported link types"
                      >
                        {SOURCES.map((name) => (
                          <li key={name}>{name}</li>
                        ))}
                      </ul>
                      <button
                        className="button primary"
                        type="submit"
                        disabled={retrySeconds > 0}
                      >
                        {retrySeconds
                          ? `Try again in ${retrySeconds}s`
                          : "Open video"}{" "}
                        <Icon name="arrow" size={18} />
                      </button>
                      <p
                        className={
                          result.kind === "error"
                            ? "error-message video-status"
                            : "video-status"
                        }
                        role="status"
                      >
                        {result.message}
                      </p>
                    </form>
                  </div>
                  <p className="video-limits" id="video-limits">
                    Public links only · Up to 10 minutes and 100 MB · Only save
                    videos you have permission to download.
                  </p>
                </section>
                {result.job && result.href ? (
                  <section
                    className="intake-guide video-player-card"
                    aria-label="Video preview"
                  >
                    <div className="video-player-heading">
                      <div>
                        <span className="eyebrow">READY TO WATCH</span>
                        <h2>VIDEO PREVIEW.</h2>
                      </div>
                      <button
                        type="button"
                        className="text-button"
                        ref={readyButton}
                        onClick={clearPreview}
                      >
                        New link
                      </button>
                    </div>
                    <div className="video-playback-frame">
                      {previewExpired ? (
                        <div className="video-expired">
                          <p role="status">
                            This preview expired. Reopen it from the same link.
                          </p>
                        </div>
                      ) : (
                        <video
                          ref={player}
                          src={result.job + "/preview"}
                          controls
                          playsInline
                          preload="metadata"
                          autoPlay={result.animation}
                          loop={result.animation}
                          muted={result.animation}
                          aria-label={
                            result.animation
                              ? "Animated GIF preview"
                              : "Video player"
                          }
                          onError={() => {
                            setPlaybackError(true);
                            if (result.job) void checkPreview(result.job);
                          }}
                        />
                      )}
                    </div>
                    <div className="video-player-actions">
                      {previewExpired || playbackError ? (
                        <>
                          {!previewExpired && (
                            <p role="alert">This preview couldn’t play.</p>
                          )}
                          <button
                            className="button primary"
                            type="button"
                            onClick={() => void openVideo(submittedUrl.current)}
                          >
                            Reopen video <Icon name="arrow" size={18} />
                          </button>
                        </>
                      ) : (
                        <>
                          <VideoShare
                            key={result.job}
                            url={result.job + "/preview"}
                          />
                          {result.gif ? (
                            <a
                              className="button secondary"
                              href={result.job + "/gif"}
                              download="cropotter-animation.gif"
                            >
                              Download GIF <Icon name="download" size={18} />
                            </a>
                          ) : !result.animation ? (
                            <button
                              className="button secondary"
                              type="button"
                              onClick={() => setAudioJob(result.job)}
                            >
                              Extract audio
                            </button>
                          ) : null}
                          <a
                            className="button secondary"
                            href={result.href}
                            download="cropotter-video.mp4"
                          >
                            Download MP4 <Icon name="download" size={18} />
                          </a>
                        </>
                      )}
                    </div>
                  </section>
                ) : (
                  <aside
                    className="intake-guide video-guide"
                    aria-label="How video downloads work"
                  >
                    <div className="guide-copy">
                      <span className="eyebrow">LESS CLUTTER. MORE VIDEO.</span>
                      <h2>
                        A PUBLIC LINK IN. <br />
                        <span>WATCH OR SAVE IT.</span>
                      </h2>
                      <p>Free to use. No ads, no account.</p>
                    </div>
                    <div className="video-demo" aria-hidden="true">
                      <div className="video-demo-top">
                        <span>LINK TO MP4</span>
                        <span>01 / 02</span>
                      </div>
                      <div className="video-demo-content">
                        <div className="video-demo-link">
                          <Icon name="link" size={22} />
                          <span>Public video link</span>
                        </div>
                        <Icon
                          name="arrow"
                          size={28}
                          style={{ transform: "rotate(90deg)" }}
                        />
                        <div className="video-demo-file">
                          <Icon name="download" size={29} />
                          <strong>VIDEO.MP4</strong>
                          <small>READY TO SAVE</small>
                        </div>
                      </div>
                      <div className="video-demo-steps">
                        <span>01&nbsp; PASTE LINK</span>
                        <span>02&nbsp; WATCH OR SAVE</span>
                      </div>
                    </div>
                  </aside>
                )}
              </div>
            )}
          </section>
        </main>
        <footer className="app-status">
          <span>
            <Icon name="shield" size={14} /> Free. No ads. No account.
          </span>
          <a href="/" className="text-button">
            ← Back to labels
          </a>
        </footer>
      </div>
      <dialog
        ref={dialog}
        className="video-details"
        aria-labelledby="video-detail-title"
      >
        <h2 id="video-detail-title">
          {details === "help" ? "Video download help" : "Video privacy"}
        </h2>
        {details === "help" ? (
          <p>
            Paste a public video link from YouTube, Instagram, Facebook, TikTok
            or X. This is a beta: some public posts may still be unavailable.
            Private posts, livestreams and playlists aren’t supported.
          </p>
        ) : (
          <p>
            CropOtter fetches the link on its server and removes the temporary
            file after the request. No account or social login is needed.
          </p>
        )}
        <form method="dialog">
          <button className="button primary">Done</button>
        </form>
      </dialog>
    </>
  );
}
