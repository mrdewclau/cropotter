import { useEffect, useRef, useState } from "react";

export const VIDEO_SHARE_MAX = 50_000_000;

export async function prepareVideoShare(
  url: string,
  signal: AbortSignal,
  maxBytes = VIDEO_SHARE_MAX,
  onProgress?: (received: number, total?: number) => void,
): Promise<File> {
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    priority: "low",
    signal,
  });
  const mime = response.headers.get("Content-Type")?.split(";")[0]?.trim();
  if (response.status !== 200 || mime !== "video/mp4" || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("Couldn’t prepare this video. Try Download MP4.");
  }

  const lengthHeader = response.headers.get("Content-Length");
  const declared = lengthHeader === null ? undefined : Number(lengthHeader);
  const length =
    declared !== undefined && Number.isSafeInteger(declared) && declared >= 0
      ? declared
      : undefined;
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
      onProgress?.(received, length);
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

type ShareState =
  | { phase: "unsupported" }
  | { phase: "preparing"; percent?: number }
  | { phase: "ready" | "sharing"; notice?: string }
  | { phase: "fallback"; notice: string };

export function VideoShare({ url }: { url: string }) {
  const [state, setState] = useState<ShareState>({ phase: "unsupported" });
  const file = useRef<File | null>(null);
  const sharing = useRef(false);

  useEffect(() => {
    try {
      if (
        typeof navigator.share !== "function" ||
        typeof navigator.canShare !== "function" ||
        !navigator.canShare({
          files: [new File(["0"], "video.mp4", { type: "video/mp4" })],
        })
      )
        return;
    } catch {
      return;
    }

    const connection = (
      navigator as Navigator & {
        connection?: EventTarget & { readonly saveData?: boolean };
      }
    ).connection;
    const saverNotice = "Data Saver is on. Use Download MP4 to save a copy.";
    if (connection?.saveData) {
      setState({ phase: "fallback", notice: saverNotice });
      return;
    }

    const controller = new AbortController();
    let disposed = false;
    let dataSaver = false;
    let lastStep = 0;
    setState({ phase: "preparing" });
    const onConnectionChange = () => {
      if (connection?.saveData && !file.current) {
        dataSaver = true;
        controller.abort();
      }
    };
    connection?.addEventListener?.("change", onConnectionChange);
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    void prepareVideoShare(
      url,
      controller.signal,
      VIDEO_SHARE_MAX,
      (received, total) => {
        if (disposed || controller.signal.aborted || !total) return;
        const step = Math.min(95, Math.floor((100 * received) / total / 5) * 5);
        if (step <= lastStep) return;
        lastStep = step;
        setState({ phase: "preparing", percent: step });
      },
    )
      .then((prepared) => {
        if (disposed) return;
        controller.signal.throwIfAborted();
        if (!navigator.canShare({ files: [prepared] })) {
          throw new Error(
            "This browser can’t share this video. Use Download MP4.",
          );
        }
        file.current = prepared;
        setState({ phase: "ready" });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        const notice = dataSaver
          ? saverNotice
          : controller.signal.aborted
            ? "Preparing the share took too long. Try Download MP4."
            : error instanceof Error && !(error instanceof TypeError)
              ? error.message
              : "Couldn’t prepare this video. Try Download MP4.";
        setState({ phase: "fallback", notice });
      })
      .finally(() => {
        window.clearTimeout(timeout);
        connection?.removeEventListener?.("change", onConnectionChange);
      });

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      connection?.removeEventListener?.("change", onConnectionChange);
      controller.abort();
      file.current = null;
      sharing.current = false;
    };
  }, [url]);

  async function share() {
    const prepared = file.current;
    if (!prepared || sharing.current) return;
    sharing.current = true;
    setState({ phase: "sharing" });
    let notice: string | undefined;
    try {
      // Native share must consume this single tap's activation, before any await.
      await navigator.share({ files: [prepared] });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        notice = "Couldn’t open the share menu. Try Download MP4.";
      }
    } finally {
      if (file.current === prepared) {
        sharing.current = false;
        setState({ phase: "ready", notice });
      }
    }
  }

  if (state.phase === "unsupported") return null;
  const notice =
    state.phase === "preparing"
      ? `Getting Save or Share ready${state.percent ? ` · ${state.percent}%` : "…"}`
      : state.notice;
  return (
    <>
      {(state.phase === "ready" || state.phase === "sharing") && (
        <button
          className="button primary"
          type="button"
          onClick={() => void share()}
          aria-disabled={state.phase === "sharing"}
        >
          {state.phase === "sharing" ? "Opening…" : "Save or Share"}
        </button>
      )}
      <p className="video-share-status" role="status">
        {notice}
      </p>
    </>
  );
}
