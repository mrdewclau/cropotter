import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./Icon.js";

const SOURCES = ["YouTube", "Instagram", "Facebook", "TikTok"];
type Result = {
  kind: "idle" | "working" | "ready" | "error";
  message?: string;
  href?: string;
};

export function VideoTool() {
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const request = useRef<AbortController | null>(null);
  const activeJob = useRef<string | null>(null);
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

  function showDetails(section: "help" | "privacy") {
    setDetails(section);
    dialog.current?.showModal();
  }

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const url = String(
      new FormData(event.currentTarget).get("url") ?? "",
    ).trim();
    const controller = new AbortController();
    request.current = controller;
    activeJob.current = null;
    setResult({ kind: "working", message: "Preparing your MP4…" });
    try {
      const response = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      const initial = await response.json().catch(() => ({}));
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
      const job = "/api/video-jobs/" + initial.id;
      activeJob.current = job;
      const deadline = Date.now() + 155_000;
      for (;;) {
        controller.signal.throwIfAborted();
        const status = await fetch(job, {
          signal: controller.signal,
          cache: "no-store",
        });
        const result = await status.json().catch(() => ({}));
        if (status.ok && result.state === "ready") break;
        if (!status.ok || result.state !== "preparing")
          throw new Error(
            typeof result.message === "string"
              ? result.message
              : "Couldn't download this video.",
          );
        if (Date.now() >= deadline)
          throw new Error(
            "This video took too long. Try a shorter public video.",
          );
        await new Promise<void>((resolve) => setTimeout(resolve, 1200));
      }
      controller.signal.throwIfAborted();
      const href = job + "/file";
      const link = document.createElement("a");
      link.href = href;
      link.download = "cropotter-video.mp4";
      link.referrerPolicy = "no-referrer";
      document.body.append(link);
      link.click();
      link.remove();
      setResult({
        kind: "ready",
        message: "MP4 ready. Save again if needed.",
        href,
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
      if (controller.signal.aborted && activeJob.current)
        void fetch(activeJob.current, {
          method: "DELETE",
          keepalive: true,
        }).catch(() => undefined);
      activeJob.current = null;
      request.current = null;
    }
  }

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
            <div className="intake-layout video-layout">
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
                  Paste a public link. Get a downloadable MP4.
                </p>
                <div className="video-form-frame">
                  <form className="link-form video-form" onSubmit={download}>
                    <label htmlFor="video-url">Video link</label>
                    <input
                      id="video-url"
                      name="url"
                      type="url"
                      required
                      maxLength={2048}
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
                      disabled={result.kind === "working"}
                    >
                      Download MP4 <Icon name="download" size={18} />
                    </button>
                    {result.kind === "working" && (
                      <button
                        className="text-button video-cancel"
                        type="button"
                        onClick={() => request.current?.abort()}
                      >
                        Cancel
                      </button>
                    )}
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
                    {result.href && (
                      <a
                        className="text-button video-save"
                        href={result.href}
                        download="cropotter-video.mp4"
                      >
                        Save MP4 again
                      </a>
                    )}
                  </form>
                </div>
                <p className="video-limits" id="video-limits">
                  Public links only · Up to 10 minutes and 100 MB · Only save
                  videos you have permission to download.
                </p>
              </section>
              <aside
                className="intake-guide video-guide"
                aria-label="How video downloads work"
              >
                <div className="guide-copy">
                  <span className="eyebrow">LESS CLUTTER. MORE VIDEO.</span>
                  <h2>
                    A PUBLIC LINK IN. <br />
                    <span>AN MP4 OUT.</span>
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
                    <span>02&nbsp; DOWNLOAD MP4</span>
                  </div>
                </div>
              </aside>
            </div>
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
            Paste a public video link from YouTube, Instagram, Facebook or
            TikTok. This is a beta: some public posts may still be unavailable.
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
