const videoPasteToken =
  /https?:\/\/[^\s<>"`]+|(?<![\w@/.:+-])(?:[\w-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|tiktok\.com|x\.com|twitter\.com)\/[^\s<>"`]+/gi;

export function videoUrlFromPaste(text: string): string {
  const matches = text.trim().match(videoPasteToken);
  if (matches?.length !== 1)
    throw new Error("Paste one public video link at a time.");
  const token = matches[0].replace(/[.,;!?\])}'’]+$/, "");
  const url = /^https?:\/\//i.test(token) ? token : "https://" + token;
  if (url.length > 2048) throw new Error("That video link is too long.");
  return url;
}

export function waitForVideo(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function retryDelaySeconds(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 12;
  return Math.min(60, Math.max(1, Number(value)));
}
