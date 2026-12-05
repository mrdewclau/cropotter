import { useEffect, useRef, useState } from "react";

export const VIDEO_SHARE_MAX = 50_000_000;

export async function prepareVideoShare(
  url: string,
  signal: AbortSignal,
  maxBytes = VIDEO_SHARE_MAX,
): Promise<File> {
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const mime = response.headers.get("Content-Type")?.split(";")[0]?.trim();
  if (response.status !== 200 || mime !== "video/mp4" || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("Couldn’t prepare this video. Try Download MP4.");
  }

  const lengthHeader = response.headers.get("Content-Length");
  const length = lengthHeader === null ? undefined : Number(lengthHeader);
  const tooBig = "This video is too large to share here. Use Download MP4.";
  if (length !== undefined && length > maxBytes) {
    void response.body.cancel().catch(() => undefined);
    throw new Error(tooBig);
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) throw new Error(tooBig);
      chunks.push(value.slice().buffer);
    }
    if (received === 0 || (length !== undefined && received !== length)) {
      throw new Error("Couldn’t prepare the full video. Try Download MP4.");
    }
    return new File(chunks, "cropotter-video.mp4", { type: "video/mp4" });
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function VideoShare({ url }: { url: string }) {
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "preparing" | "ready" | "sharing"
  >("idle");
  const [notice, setNotice] = useState("");
  const file = useRef<File | null>(null);
  const pending = useRef<AbortController | null>(null);
  const sharing = useRef(false);

  useEffect(() => {
    try {
      setSupported(
        typeof navigator.share === "function" &&
          typeof navigator.canShare === "function" &&
          navigator.canShare({
            files: [new File(["0"], "video.mp4", { type: "video/mp4" })],
          }),
      );
    } catch {
      setSupported(false);
    }
    return () => {
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
      file.current = null;
    };
  }, []);

  async function share() {
    if (pending.current || sharing.current) return;
    if (file.current) {
      sharing.current = true;
      setPhase("sharing");
      setNotice("");
      try {
        // Invoke synchronously in this tap, before awaiting anything.
        await navigator.share({ files: [file.current] });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setNotice("Couldn’t open the share menu. Try Download MP4.");
        }
      } finally {
        sharing.current = false;
        setPhase("ready");
      }
      return;
    }

    const controller = new AbortController();
    pending.current = controller;
    setPhase("preparing");
    setNotice("Getting the video ready to share…");
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    try {
      const prepared = await prepareVideoShare(url, controller.signal);
      if (pending.current !== controller) return;
      if (!navigator.canShare({ files: [prepared] })) {
        throw new Error(
          "This browser can’t share this video. Use Download MP4.",
        );
      }
      file.current = prepared;
      setPhase("ready");
      setNotice("Ready. Tap Open share menu to save or share.");
    } catch (error) {
      if (pending.current !== controller) return;
      if (!controller.signal.aborted) {
        setNotice(
          error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : "Couldn’t prepare this video. Try Download MP4.",
        );
      } else {
        setNotice("Preparing the share took too long. Try Download MP4.");
      }
      setPhase("idle");
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
  }

  if (!supported) return null;
  return (
    <>
      <button
        className="button primary"
        type="button"
        onClick={() => void share()}
        aria-disabled={phase === "preparing" || phase === "sharing"}
      >
        {phase === "preparing"
          ? "Preparing…"
          : phase === "sharing"
            ? "Opening…"
            : phase === "ready"
              ? "Open share menu"
              : "Save or Share"}
      </button>
      <p className="video-share-status" role="status">
        {notice}
      </p>
    </>
  );
}
