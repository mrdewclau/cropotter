import { describe, expect, it } from "vitest";
import {
  allowedVideoHost,
  canonicalVideo,
  extractorFailure,
  resolveSharedVideo,
} from "../server/video.js";
describe("video provider failures", () => {
  it.each(["you're", "you’re", "you are"])(
    "recognizes the explicit YouTube server sign-in challenge: %s",
    (spelling) => {
      const diagnostic = `WARNING: upstream detail
ERROR: [youtube] BaW_jenozKc: Sign in to confirm ${spelling} not a bot. Internal detail.`;
      const failure = extractorFailure("www.youtube.com", diagnostic);
      expect(failure.message).toContain("isn’t a file size issue");
      expect(failure.message).not.toMatch(/BaW_jenozKc|Internal detail/);
      expect(extractorFailure("x.com", diagnostic).message).not.toContain(
        "asking CropOtter’s server to sign in",
      );
    },
  );
  it("does not mistake other errors for a server sign-in challenge", () => {
    expect(
      extractorFailure(
        "www.youtube.com",
        "ERROR: [youtube] BaW_jenozKc: Requested format is not available",
      ).message,
    ).not.toContain("asking CropOtter’s server to sign in");
  });
});
describe("video URL scope", () => {
  it.each([
    [
      "https://youtu.be/BaW_jenozKc?t=20",
      "https://www.youtube.com/watch?v=BaW_jenozKc",
    ],
    [
      "https://www.youtube.com/watch?v=BaW_jenozKc&list=RDBaW_jenozKc&start_radio=1",
      "https://www.youtube.com/watch?v=BaW_jenozKc",
    ],
    [
      "https://www.instagram.com/reel/ABCD/?igsh=tracking",
      "https://www.instagram.com/reel/ABCD/",
    ],
    ["https://www.facebook.com/reel/123", "https://www.facebook.com/reel/123"],
    ["https://vm.tiktok.com/ZMfoo/?secret=1", "https://vm.tiktok.com/ZMfoo/"],
    [
      "https://x.com/Example/status/2126338898959958133?s=46",
      "https://x.com/i/status/2126338898959958133",
    ],
    [
      "https://mobile.twitter.com/Example/status/1600649710662213632/video/2/?ref_src=example",
      "https://x.com/i/status/1600649710662213632/video/2",
    ],
    [
      "https://x.com/i/web/status/2126338898959958133",
      "https://x.com/i/status/2126338898959958133",
    ],
    [
      "https://x.com/i/status/2126338898959958133",
      "https://x.com/i/status/2126338898959958133",
    ],
  ])("canonicalizes %s", (raw, expected) =>
    expect(canonicalVideo(raw).href).toBe(expected),
  );
  it.each([
    "https://127.0.0.1",
    "https://www.youtube.com@private.net/watch?v=BaW_jenozKc",
    "https://www.youtube.com.bad.com/watch?v=BaW_jenozKc",
    "https://youtube.com/redirect?q=https://bad.net",
    "http://youtube.com/watch?v=BaW_jenozKc",
    "https://youtube.com:994/watch?v=BaW_jenozKc",
    "https://www.tiktok.com/@user",
    "https://www.youtube.com/playlist?list=123",
    "https://x.com/Example",
    "https://x.com/i/spaces/12345",
    "https://x.com/i/status/123/video/5",
    "https://x.com/i/status/123456/photo/1",
    "https://x.com.evil.example/i/status/123",
    "https://t.co/example",
    "https://video.twimg.com/example.mp4",
  ])("rejects %s", (url) => expect(() => canonicalVideo(url)).toThrow());
  it("limits outgoing hosts to platform domains", () => {
    expect(allowedVideoHost("edge.googlevideo.com")).toBe(true);
    expect(allowedVideoHost("notgooglevideo.com")).toBe(false);
    expect(allowedVideoHost("googlevideo.com.internal")).toBe(false);
    expect(allowedVideoHost("169.254.169.254")).toBe(false);
    expect(allowedVideoHost("api.x.com")).toBe(true);
    expect(allowedVideoHost("video.twimg.com")).toBe(true);
    expect(allowedVideoHost("unexpected.x.com")).toBe(false);
    expect(allowedVideoHost("video.twimg.com.example.net")).toBe(false);
  });
});

import { createVideoRoute } from "../server/video.js";
import { createServer } from "node:http";
import { writeFile, stat, open } from "node:fs/promises";
import { join } from "node:path";
import { once } from "node:events";

it("serves a bounded MP4 and removes its private work directory", async () => {
  let outputDir = "";
  const fixture = Buffer.from("1234ftypisom0000");
  const route = createVideoRoute(true, false, async (_url, dir) => {
    outputDir = dir;
    await writeFile(join(dir, "video.mp4"), fixture);
  });
  const server = createServer(route).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address() as { port: number };
    const endpoint = `http://127.0.0.1:${port}/api/video`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"url":"https://youtu.be/BaW_jenozKc"}',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(fixture);
    await expect
      .poll(
        async () =>
          await stat(outputDir).then(
            () => true,
            () => false,
          ),
      )
      .toBe(false);
    const forbidden = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://other.example",
      },
      body: '{"url":"https://youtu.be/BaW_jenozKc"}',
    });
    expect(forbidden.status).toBe(403);
    const limited = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"url":"https://youtu.be/BaW_jenozKc"}',
    });
    expect(limited.status).toBe(429);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("prepares a 96 MB MP4 and serves seekable bytes without a large JSON payload", async () => {
  const route = createVideoRoute(true, false, async (_url, dir) => {
    const h = await open(join(dir, "video.mp4"), "w");
    try {
      await h.write(Buffer.from("1234ftypisom0000"));
      await h.truncate(96_000_000);
      await h.write(Buffer.from("tail"), 0, 4, 95_999_996);
    } finally {
      await h.close();
    }
  });
  const server = createServer(route).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address() as { port: number };
    const endpoint = `http://127.0.0.1:${port}/api/video-jobs`;
    const init = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"url":"https://youtu.be/BaW_jenozKc"}',
    });
    expect(init.status).toBe(202);
    const { id } = await init.json();
    expect(id).toMatch(/^[a-f0-9]{48}$/);
    const job = `${endpoint}/${id}`;
    await expect
      .poll(async () => (await (await fetch(job)).json()).state)
      .toBe("ready");
    const head = await fetch(job + "/file", { method: "HEAD" });
    expect(head.headers.get("content-length")).toBe("96000000");
    const last = await fetch(job + "/file", { headers: { range: "bytes=-4" } });
    expect(last.status).toBe(206);
    expect(last.headers.get("content-range")).toBe(
      "bytes 95999996-95999999/96000000",
    );
    expect(await last.text()).toBe("tail");
    const preview = await fetch(job + "/preview", {
      headers: { range: "bytes=4-7" },
    });
    expect(preview.status).toBe(206);
    expect(preview.headers.get("content-disposition")).toBe("inline");
    expect(await preview.text()).toBe("ftyp");
    const lease = await fetch(job + "/lease", { method: "POST" });
    expect(lease.status).toBe(204);
    expect(head.headers.get("content-disposition")).toContain("attachment");
    const bad = await fetch(job + "/file", {
      headers: { range: "bytes=96000000-" },
    });
    expect(bad.status).toBe(416);
    await fetch(job, { method: "DELETE" });
    expect((await fetch(job)).status).toBe(404);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

import { encodeProgressReader, inspectVideoProbe } from "../server/video.js";
it("distinguishes VP9-in-MP4 from Apple-friendly picture and audio", () => {
  const data = {
    format: { duration: "15.51" },
    streams: [
      { codec_type: "video", codec_name: "vp9", pix_fmt: "yuv420p" },
      { codec_type: "audio", codec_name: "aac" },
    ],
  };
  expect(inspectVideoProbe(JSON.stringify(data))).toMatchObject({
    videoCompatible: false,
    audioCompatible: true,
    hasAudio: true,
  });
  data.streams[0].codec_name = "h264";
  expect(inspectVideoProbe(JSON.stringify(data))).toMatchObject({
    videoCompatible: true,
    audioCompatible: true,
    hasAudio: true,
  });
  expect(() =>
    inspectVideoProbe(JSON.stringify({ ...data, streams: [data.streams[1]] })),
  ).toThrow(/video track/);
  expect(() =>
    inspectVideoProbe(JSON.stringify({ ...data, format: { duration: "601" } })),
  ).toThrow(/10-minute/);
});

describe("public Facebook share redirects", () => {
  const signal = new AbortController().signal;
  const share = canonicalVideo(
    "https://www.facebook.com/share/r/Example/?tracking=secret",
  );
  it("expands the share URL to the direct Reel without tracking parameters", async () => {
    const resolved = await resolveSharedVideo(share, signal, async (url) => {
      expect(url.href).toBe("https://www.facebook.com/share/r/Example/");
      return { status: 302, location: "/reel/1234567890/?tracking=discard" };
    });
    expect(resolved.href).toBe("https://www.facebook.com/reel/1234567890/");
  });
  it("handles a Facebook short link going through a share page", async () => {
    const short = canonicalVideo("https://fb.watch/Example/");
    const seen: string[] = [];
    const resolved = await resolveSharedVideo(short, signal, async (url) => {
      seen.push(url.hostname);
      return {
        status: 302,
        location:
          url.hostname === "fb.watch" ? share.href : "/watch/?v=1234567890",
      };
    });
    expect(seen).toEqual(["fb.watch", "www.facebook.com"]);
    expect(resolved.href).toBe("https://www.facebook.com/watch/?v=1234567890");
  });
  it.each([
    "/login.php?next=/reel/123",
    "https://www.instagram.com/reel/Example/",
    "/share/r/Example/",
  ])(
    "does not send a non-video destination or a loop to the downloader (%s)",
    async (location) => {
      let requests = 0;
      await expect(
        resolveSharedVideo(share, signal, async () => {
          requests++;
          return { status: 302, location };
        }),
      ).rejects.toMatchObject({ code: "VIDEO_SHARE_UNAVAILABLE" });
      expect(requests).toBeLessThanOrEqual(3);
    },
  );
});

it("cleans Instagram share URLs into direct Reels with no tracking parameters", async () => {
  const share = canonicalVideo(
    "https://instagram.com/share/Example?igsh=discard",
  );
  const resolved = await resolveSharedVideo(
    share,
    new AbortController().signal,
    async (url) => {
      expect(url.href).toBe("https://www.instagram.com/share/Example");
      return { status: 302, location: "/reel/ReelExample/?evlk=discard" };
    },
  );
  expect(resolved.href).toBe("https://www.instagram.com/reel/ReelExample/");
});
it("keeps Instagram's nested share paths and refuses cross-platform handoffs", async () => {
  const share = canonicalVideo("https://www.instagram.com/share/reel/Example/");
  await expect(
    resolveSharedVideo(share, new AbortController().signal, async () => ({
      status: 302,
      location: "https://www.facebook.com/reel/123",
    })),
  ).rejects.toMatchObject({ code: "VIDEO_SHARE_UNAVAILABLE" });
});

it("reports measured FFmpeg timestamps monotonically and never marks the file ready", () => {
  const values: number[] = [];
  const progress = encodeProgressReader(80, (value) => values.push(value));
  progress("out_time_us=N/A\nframe=0\nout_ti");
  progress("me_us=0\nprogress=continue\nout_time_us=20000000\n");
  progress("out_time_us=19000000\r\n");
  progress("out_time_us=80000000\nprogress=end\n");
  expect(values).toEqual([0, 25, 99]);
});

it.each([
  [
    "https://www.youtube-nocookie.com/embed/BaW_jenozKc?rel=0",
    "https://www.youtube.com/watch?v=BaW_jenozKc",
  ],
  [
    "https://www.youtube.com/embed/BaW_jenozKc",
    "https://www.youtube.com/watch?v=BaW_jenozKc",
  ],
  [
    "https://music.youtube.com/watch/?v=BaW_jenozKc",
    "https://www.youtube.com/watch?v=BaW_jenozKc",
  ],
])("normalizes known embeds and aliases: %s", (url, expected) => {
  expect(canonicalVideo(url).href).toBe(expected);
});

it("uses bounded GET when a public share link does not give a HEAD redirect", async () => {
  const calls: string[] = [];
  const url = await resolveSharedVideo(
    canonicalVideo("https://fb.watch/Example/"),
    new AbortController().signal,
    async (_url, _signal, method) => {
      calls.push(method);
      return method === "HEAD"
        ? { status: 405 }
        : { status: 302, location: "https://www.facebook.com/reel/123456/" };
    },
  );
  expect(calls).toEqual(["HEAD", "GET"]);
  expect(url.href).toBe("https://www.facebook.com/reel/123456/");
});

it("does not retry a refused share request as GET", async () => {
  const calls: string[] = [];
  await expect(
    resolveSharedVideo(
      canonicalVideo("https://www.instagram.com/share/Example"),
      new AbortController().signal,
      async (_url, _signal, method) => {
        calls.push(method);
        return { status: 403 };
      },
    ),
  ).rejects.toMatchObject({ code: "VIDEO_SHARE_UNAVAILABLE" });
  expect(calls).toEqual(["HEAD"]);
});

describe("public TikTok share redirects", () => {
  const signal = new AbortController().signal;
  const share = canonicalVideo("https://www.tiktok.com/t/Example/");
  const direct = "https://www.tiktok.com/@example/video/1234567890";

  it.each([
    share.href,
    "https://vm.tiktok.com/Example/",
    "https://vt.tiktok.com/Example/",
  ])("resolves %s to a direct video before extraction", async (input) => {
    const calls: string[] = [];
    const resolved = await resolveSharedVideo(
      canonicalVideo(input),
      signal,
      async (url) => {
        calls.push(url.href);
        return { status: 301, location: direct + "?_r=1&_t=discard" };
      },
    );
    expect(calls).toEqual([input]);
    expect(resolved.href).toBe(direct);
  });

  it("follows a TikTok short-to-short redirect before returning the direct video", async () => {
    const calls: string[] = [];
    const resolved = await resolveSharedVideo(share, signal, async (url) => {
      calls.push(url.href);
      return {
        status: 302,
        location:
          url.href === share.href ? "https://vm.tiktok.com/Next/" : direct,
      };
    });
    expect(calls).toEqual([share.href, "https://vm.tiktok.com/Next/"]);
    expect(resolved.href).toBe(direct);
  });

  it("rejects non-video destinations without fetching them", async () => {
    for (const location of [
      "/login",
      "https://www.instagram.com/reel/Example/",
    ]) {
      const calls: string[] = [];
      await expect(
        resolveSharedVideo(share, signal, async (url) => {
          calls.push(url.href);
          return { status: 302, location };
        }),
      ).rejects.toMatchObject({ code: "VIDEO_SHARE_UNAVAILABLE" });
      expect(calls).toEqual([share.href]);
    }
  });

  it("does not send direct TikTok videos through the redirect resolver", async () => {
    const result = await resolveSharedVideo(
      canonicalVideo(direct),
      signal,
      async () => {
        throw new Error("unexpected redirect lookup");
      },
    );
    expect(result.href).toBe(direct);
  });
});

it("identifies X GIFs without treating ordinary silent MP4s as GIFs", async () => {
  const { isXGifMedia } = await import("../server/video.js");
  expect(
    isXGifMedia("https://video.twimg.com/tweet_video/HSbkx59W0AENuVq.mp4"),
  ).toBe(true);
  expect(
    isXGifMedia("https://video.twimg.com/ext_tw_video/1/pu/vid/silent.mp4"),
  ).toBe(false);
  expect(
    isXGifMedia("https://video.twimg.com.example.net/tweet_video/ABC.mp4"),
  ).toBe(false);
  expect(isXGifMedia("https://video.twimg.com/tweet_video_thumb/ABC.jpg")).toBe(
    false,
  );
  expect(isXGifMedia(undefined)).toBe(false);
});

it("offers a real GIF under the same X job and preserves its MP4", async () => {
  const { execFileSync } = await import("node:child_process");
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
  } catch {
    return;
  } // FFmpeg-dependent coverage; unit tests can run without system encoders.
  const route = createVideoRoute(true, false, async (_url, dir) => {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=96x96:rate=10",
      "-t",
      "1",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      join(dir, "video.mp4"),
    ]);
    return true;
  });
  const server = createServer(route).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address() as { port: number };
    const root = `http://127.0.0.1:${port}/api/video-jobs`;
    const started = await fetch(root, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://x.com/example/status/123" }),
    });
    expect(started.status).toBe(202);
    const { id } = await started.json();
    const job = `${root}/${id}`;
    await expect
      .poll(async () => (await (await fetch(job)).json()).state)
      .toBe("ready");
    expect(await (await fetch(job)).json()).toMatchObject({
      gif: true,
      animation: true,
    });
    const gif = await fetch(job + "/gif");
    expect(gif.headers.get("content-type")).toBe("image/gif");
    expect(gif.headers.get("content-disposition")).toContain(
      "cropotter-animation.gif",
    );
    const bytes = Buffer.from(await gif.arrayBuffer());
    expect(bytes.subarray(0, 6).toString()).toBe("GIF89a");
    expect(bytes.includes(Buffer.from("NETSCAPE2.0"))).toBe(true);
    expect(bytes.at(-1)).toBe(0x3b);
    const mp4 = await fetch(job + "/file");
    expect(mp4.headers.get("content-type")).toBe("video/mp4");
    expect(
      Buffer.from(await mp4.arrayBuffer())
        .subarray(4, 8)
        .toString(),
    ).toBe("ftyp");
    await fetch(job, { method: "DELETE" });
    expect((await fetch(job + "/gif")).status).toBe(404);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
