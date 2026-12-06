import { AudioInputError, extractAudio } from "./lib/audio-extract.js";

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    let last = -1;
    const result = await extractAudio(event.data, (fraction) => {
      const percent = Math.min(99, Math.round(fraction * 100));
      if (Number.isFinite(percent) && percent > last) {
        last = percent;
        self.postMessage({ progress: percent });
      }
    });
    self.postMessage(result, { transfer: [result.buffer] });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof AudioInputError
          ? error.message
          : "Couldn’t read this video. Try a fresh copy of the original.",
    });
  }
};
