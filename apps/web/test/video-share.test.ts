import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareVideoShare } from "../src/VideoShare";

const signal = new AbortController().signal;
const body = "ftyp-video-bytes";

afterEach(() => vi.unstubAllGlobals());

function reply(headers: Record<string, string>, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status, headers })),
  );
}

describe("in-player video share preparation", () => {
  it("creates a named file from the complete preview", async () => {
    reply({
      "Content-Type": "video/mp4",
      "Content-Length": String(body.length),
    });
    const file = await prepareVideoShare("/api/video-jobs/a/preview", signal);
    expect(file.name).toBe("cropotter-video.mp4");
    expect(file.type).toBe("video/mp4");
    expect(await file.text()).toBe(body);
  });

  it("rejects an oversized declared length before buffering", async () => {
    reply({ "Content-Type": "video/mp4", "Content-Length": "999" });
    await expect(prepareVideoShare("/preview", signal, 100)).rejects.toThrow(
      /too large.*Download MP4/,
    );
  });

  it("bounds actual bytes without a length header", async () => {
    reply({ "Content-Type": "video/mp4" });
    await expect(prepareVideoShare("/preview", signal, 5)).rejects.toThrow(
      /too large.*Download MP4/,
    );
  });

  it("rejects truncated responses instead of offering a corrupt file", async () => {
    reply({
      "Content-Type": "video/mp4",
      "Content-Length": String(body.length + 1),
    });
    await expect(prepareVideoShare("/preview", signal)).rejects.toThrow(
      /full video/,
    );
  });

  it("does not treat an error or a partial response as an MP4", async () => {
    reply({ "Content-Type": "application/json" }, 404);
    await expect(prepareVideoShare("/preview", signal)).rejects.toThrow(
      /Download MP4/,
    );
    reply({ "Content-Type": "video/mp4" }, 206);
    await expect(prepareVideoShare("/preview", signal)).rejects.toThrow(
      /Download MP4/,
    );
  });
});
