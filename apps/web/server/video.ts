import { randomBytes } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readdir, rename, rm, stat } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { connect, isIP, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { isPublicAddress, LinkError } from "./url-policy.js";

const LEGACY_MAX = 24 * 1024 * 1024;
export const VIDEO_MAX = 100_000_000;
const TTL = 120_000;
const GIF_MAX_BYTES = 24 * 1024 * 1024;
const GIF_MAX_SECONDS = 30;
const JOB_TIMEOUT = 150_000;
type Stage = "checking" | "fetching" | "preparing";
const runFile = promisify(execFile);
export function canonicalVideo(value: string): URL {
  try {
    if (value.length > 2048) throw Error();
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port)
      throw Error();
    const h = u.hostname;
    const p = u.pathname;
    if (
      [
        "x.com",
        "www.x.com",
        "m.x.com",
        "mobile.x.com",
        "twitter.com",
        "www.twitter.com",
        "m.twitter.com",
        "mobile.twitter.com",
      ].includes(h)
    ) {
      const post =
        /^\/(?:[a-z0-9_]{1,15}\/status|i\/web\/status|statuses)\/([1-9]\d{0,19})(?:\/video\/([1-4]))?\/?$/i.exec(
          p,
        );
      if (post)
        return new URL(
          `https://x.com/i/status/${post[1]}${post[2] ? `/video/${post[2]}` : ""}`,
        );
    }
    if (
      [
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
        "youtu.be",
        "www.youtube-nocookie.com",
        "youtube-nocookie.com",
      ].includes(h)
    ) {
      const id =
        h === "youtu.be"
          ? /^\/([\w-]+)\/?$/.exec(p)?.[1]
          : h.endsWith("youtube-nocookie.com")
            ? /^\/embed\/([\w-]+)\/?$/.exec(p)?.[1]
            : /^\/watch\/?$/.test(p)
              ? u.searchParams.get("v")
              : /^\/(?:shorts|live|embed)\/([\w-]+)\/?$/.exec(p)?.[1];
      if (id && /^[\w-]{11}$/.test(id))
        return new URL(`https://www.youtube.com/watch?v=${id}`);
    }
    if (
      ["instagram.com", "www.instagram.com"].includes(h) &&
      /^\/(?:(?:reel|reels|p|tv)\/[\w-]+|share\/(?:reel\/)?[\w-]+)\/?$/.test(p)
    )
      return new URL("https://www.instagram.com" + p);
    if (h === "fb.watch" && /^\/[\w-]+\/?$/.test(p))
      return new URL("https://fb.watch" + p);
    if (
      [
        "facebook.com",
        "www.facebook.com",
        "m.facebook.com",
        "web.facebook.com",
      ].includes(h)
    ) {
      if (
        /^\/(?:reel\/[0-9]+|share\/[rv]\/[\w-]+|[\w.-]+\/videos\/[0-9]+)\/?$/.test(
          p,
        )
      )
        return new URL("https://www.facebook.com" + p);
      const id = u.searchParams.get("v");
      if (
        ["/watch", "/watch/", "/video.php"].includes(p) &&
        id &&
        /^\d+$/.test(id)
      )
        return new URL("https://www.facebook.com/watch/?v=" + id);
    }
    if (
      ["vm.tiktok.com", "vt.tiktok.com"].includes(h) &&
      /^\/[\w-]+\/?$/.test(p)
    )
      return new URL("https://" + h + p);
    if (["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(h)) {
      if (/^\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+)\/?$/.test(p))
        return new URL("https://www.tiktok.com" + p);
    }
  } catch {
    /* Give all malformed links the same message. */
  }
  throw new LinkError(
    400,
    "VIDEO_URL",
    "Paste a public video link from YouTube, Instagram, Facebook, TikTok or X.",
  );
}

const SHARE_REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

const SHARE_TARGET = {
  Facebook: "www.facebook.com",
  Instagram: "www.instagram.com",
  TikTok: "www.tiktok.com",
} as const;

function sharePlatform(url: URL): keyof typeof SHARE_TARGET | undefined {
  if (
    url.hostname === "fb.watch" ||
    (url.hostname === "www.facebook.com" &&
      /^\/share\/[rv]\//.test(url.pathname))
  )
    return "Facebook";
  if (
    url.hostname === "www.instagram.com" &&
    url.pathname.startsWith("/share/")
  )
    return "Instagram";
  if (
    url.hostname === "vm.tiktok.com" ||
    url.hostname === "vt.tiktok.com" ||
    (url.hostname === "www.tiktok.com" && url.pathname.startsWith("/t/"))
  )
    return "TikTok";
  return undefined;
}

async function shareHeaders(
  url: URL,
  signal: AbortSignal,
  method: "HEAD" | "GET",
): Promise<{ status: number; location?: string }> {
  const addresses = await lookup(url.hostname, { all: true });
  signal.throwIfAborted();
  const address = addresses[0];
  if (!address || addresses.some((x) => !isPublicAddress(x.address)))
    throw new Error("Invalid public address");
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method,
        headers: { "User-Agent": "CropOtter/1.0" },
        agent: false,
        signal,
        family: address.family,
        maxHeaderSize: 16 * 1024,
        lookup: (_hostname, _options, callback) =>
          callback(null, address.address, address.family),
      },
      (response) => {
        resolve({
          status: response.statusCode ?? 0,
          location: response.headers.location,
        });
        response.destroy();
      },
    );
    req.once("error", reject);
    req.end();
  });
}

export async function resolveSharedVideo(
  original: URL,
  signal: AbortSignal,
  readHeaders = shareHeaders,
): Promise<URL> {
  const platform = sharePlatform(original);
  if (!platform) return original;
  const targetHost = SHARE_TARGET[platform];
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(6_000)]);
  let url = original;
  try {
    for (let i = 0; i < 3; i++) {
      bounded.throwIfAborted();
      let response = await readHeaders(url, bounded, "HEAD");
      if ([200, 405, 501].includes(response.status))
        response = await readHeaders(url, bounded, "GET");
      bounded.throwIfAborted();
      const { status, location } = response;
      if (!SHARE_REDIRECT_CODES.has(status) || !location) break;
      const destination = canonicalVideo(new URL(location, url).href);
      const next = sharePlatform(destination);
      if (next === platform) {
        url = destination;
      } else if (!next && destination.hostname === targetHost) {
        return destination;
      } else {
        break;
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  throw new LinkError(
    422,
    "VIDEO_SHARE_UNAVAILABLE",
    `${platform} didn’t return a public video for this share link. Check that the post is public, or paste its direct Reel or video URL.`,
  );
}

const suffixes = [
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "googlevideo.com",
  "youtubei.googleapis.com",
  "instagram.com",
  "cdninstagram.com",
  "facebook.com",
  "fb.watch",
  "fbcdn.net",
  "fbsbx.com",
  "tiktok.com",
  "tiktokv.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "byteoversea.com",
  "ibytedtos.com",
  "muscdn.com",
];
const xVideoHosts = new Set([
  "x.com",
  "api.x.com",
  "twitter.com",
  "api.twitter.com",
  "video.twimg.com",
]);
export function allowedVideoHost(host: string): boolean {
  return (
    xVideoHosts.has(host) ||
    suffixes.some((s) => host === s || host.endsWith("." + s))
  );
}

async function proxy(max: number, onlyX = false) {
  const sockets = new Set<Socket>();
  let received = 0;
  let closed = false;
  const keep = (s: Socket) => {
    sockets.add(s);
    s.on("error", () => s.destroy());
    s.once("close", () => sockets.delete(s));
    s.setTimeout(12_000, () => s.destroy());
  };
  const server = createServer((_req, res) => {
    res.writeHead(403);
    res.end();
  });
  const close = () => {
    closed = true;
    server.close();
    for (const s of sockets) s.destroy();
  };
  server.maxConnections = 12;
  server.on("connection", keep);
  server.on("connect", async (req, stream, head) => {
    const client = stream as Socket;
    try {
      const host = /^([a-z0-9.-]+):443$/.exec(req.url ?? "")?.[1];
      if (
        !host ||
        !(onlyX
          ? xVideoHosts.has(host)
          : allowedVideoHost(host) && !xVideoHosts.has(host))
      )
        throw Error();
      const addresses = await lookup(host, { all: true });
      if (
        closed ||
        client.destroyed ||
        !addresses.length ||
        addresses.some((x) => !isPublicAddress(x.address))
      )
        throw Error();
      const target = connect({
        host: addresses[0].address,
        port: 443,
        family: addresses[0].family,
      });
      keep(target);
      target.on("data", (chunk: Buffer) => {
        received += chunk.length;
        if (received > max + 24 * 1024 * 1024) close();
      });
      target.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) target.write(head);
        client.pipe(target).pipe(client);
      });
      target.once("close", () => client.destroy());
      client.once("close", () => target.destroy());
    } catch {
      if (!client.destroyed)
        client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close,
  };
}

export function extractorFailure(hostname: string, stderr: string): LinkError {
  if (
    hostname === "www.youtube.com" &&
    /^ERROR: \[youtube\] [\w-]{11}: Sign in to confirm you(?:['’]re| are) not a bot\b/im.test(
      stderr,
    )
  ) {
    return new LinkError(
      422,
      "YOUTUBE_AUTOMATED_ACCESS_BLOCKED",
      "YouTube is asking CropOtter’s server to sign in. This isn’t a file size issue. You can still open the original link on YouTube.",
    );
  }
  return new LinkError(
    422,
    "VIDEO_UNAVAILABLE",
    "Couldn't download this video. It may be unavailable, restricted, or over the size limit.",
  );
}

export function isXGifMedia(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      url.origin === "https://video.twimg.com" &&
      !url.username &&
      !url.password &&
      /^\/tweet_video\/[\w-]+\.mp4$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

async function extract(
  url: URL,
  dir: string,
  signal: AbortSignal,
  executable: string,
  max: number,
  onStage?: (stage: Stage, encodedPercent?: number) => void,
): Promise<boolean | void> {
  const video = await resolveSharedVideo(url, signal);
  const isX = video.hostname === "x.com";
  const gateway = await proxy(max, isX);
  let animation = false;
  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        executable,
        [
          "--ignore-config",
          "--no-plugin-dirs",
          "--no-cookies",
          "--no-cookies-from-browser",
          "--no-playlist",
          "--playlist-items",
          "1",
          "--no-js-runtimes",
          "--js-runtimes",
          `node:${process.execPath}`,
          "--use-extractors",
          isX
            ? "twitter"
            : "youtube,youtube:tab,instagram.*,facebook.*,tiktok.*",
          "--proxy",
          gateway.url,
          "--socket-timeout",
          "7",
          "--retries",
          "0",
          "--extractor-retries",
          "0",
          "--match-filters",
          "!is_live & !was_live & duration <=? 600",
          ...(isX
            ? ["--no-simulate", "--print", "after_move:CO_X_MEDIA %(url)j"]
            : []),
          "--format",
          (isX
            ? [
                // X's direct MP4 variants may not declare their codecs; probe the
                // downloaded container. Prefer muxed video before split HLS.
                "bv*[ext=mp4][protocol=https][url^='https://video.twimg.com/tweet_video/']",
                "b[ext=mp4][protocol=https][height<=720]",
                "b[ext=mp4][protocol=https][width<=720]",
                "bv[ext=mp4][protocol^=m3u8][height<=720]+ba[ext=mp4][protocol^=m3u8]",
                "bv[ext=mp4][protocol^=m3u8][width<=720]+ba[ext=mp4][protocol^=m3u8]",
                "b[ext=mp4][protocol^=m3u8][height<=720]",
                "b[ext=mp4][protocol^=m3u8][width<=720]",
              ]
            : [
                // Prefer compatible video and audio at a useful size. Fall back
                // to the existing formats when the platform only supplies VP9.
                "b[ext=mp4][protocol=https][vcodec~='^(avc1|h264)'][acodec~='^(mp4a|aac)'][height>=360][width>=360][height<=720]",
                "b[ext=mp4][protocol=https][vcodec~='^(avc1|h264)'][acodec~='^(mp4a|aac)'][height>=360][width>=360][width<=720]",
                "bv[ext=mp4][protocol=https][vcodec~='^(avc1|h264)'][height>=360][width>=360][height<=720]+ba[ext=m4a][protocol=https][acodec~='^(mp4a|aac)']",
                "bv[ext=mp4][protocol=https][vcodec~='^(avc1|h264)'][height>=360][width>=360][width<=720]+ba[ext=m4a][protocol=https][acodec~='^(mp4a|aac)']",
                "b[ext=mp4][protocol=https][height<=720]",
                "b[ext=mp4][protocol=https][width<=720]",
                "bv[ext=mp4][protocol=https][height<=720]+ba[ext=m4a][protocol=https]",
                "bv[ext=mp4][protocol=https][width<=720]+ba[ext=m4a][protocol=https]",
                "b[ext=mp4][protocol=m3u8_native][height<=720]",
                "b[ext=mp4][protocol=m3u8_native][width<=720]",
              ]
          ).join("/"),
          "--downloader",
          "m3u8:native",
          "--merge-output-format",
          "mp4",
          "--postprocessor-args",
          "ffmpeg_i:-protocol_whitelist file,pipe",
          "--max-filesize",
          String(max),
          "--newline",
          "--progress",
          "--progress-template",
          "download:CO_VIDEO_FETCH",
          "--no-cache-dir",
          "--no-mtime",
          "--no-part",
          "--output",
          "video.%(ext)s",
          "--",
          video.href,
        ],
        {
          cwd: dir,
          env: {
            PATH: process.env.PATH,
            HOME: dir,
            TMPDIR: dir,
            LANG: "C.UTF-8",
            PYTHONDONTWRITEBYTECODE: "1",
            NODE_OPTIONS: "--max-old-space-size=128",
          },
          stdio: [
            "ignore",
            "pipe",
            video.hostname === "www.youtube.com" ? "pipe" : "ignore",
          ],
          detached: true,
        },
      );
      // Keep just a bounded tail for a known message. Never log or return raw diagnostics.
      let diagnosticTail = "";
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        diagnosticTail = (diagnosticTail + chunk).slice(-8192);
      });
      let progressTail = "";
      let mediaTail = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        const combined = progressTail + chunk.toString("utf8");
        if (combined.includes("CO_VIDEO_FETCH")) onStage?.("fetching");
        progressTail = combined.slice(-24);
        if (!isX) return;
        const lines = (mediaTail + chunk.toString("utf8")).split("\n");
        mediaTail = (lines.pop() ?? "").slice(-4096);
        for (const line of lines) {
          if (!line.startsWith("CO_X_MEDIA ") || line.length > 4096) continue;
          try {
            animation = isXGifMedia(JSON.parse(line.slice(11)));
          } catch {
            // An absent or unknown media URL does not change normal MP4 handling.
          }
        }
      });
      const kill = () => {
        if (child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            /* already exited */
          }
        }
      };
      signal.addEventListener("abort", kill, { once: true });
      const interval = setInterval(() => {
        void readdir(dir)
          .then(async (files) => {
            let size = 0;
            for (const f of files)
              size += (await stat(join(dir, f)).catch(() => null))?.size ?? 0;
            if (size > 2 * max + 8 * 1024 * 1024) kill();
          })
          .catch(() => kill());
      }, 150);
      child.once("error", (error) => {
        clearInterval(interval);
        signal.removeEventListener("abort", kill);
        reject(error);
      });
      child.once("close", (code) => {
        clearInterval(interval);
        signal.removeEventListener("abort", kill);
        if (code === 0 && !signal.aborted) resolve();
        else reject(extractorFailure(video.hostname, diagnosticTail));
      });
    });
  } finally {
    gateway.close();
  }
  onStage?.("preparing");
  const output = await verifyOutput(dir, max);
  await normalizeVideo(output.file, dir, max, signal, (percent) =>
    onStage?.("preparing", percent),
  );
  return animation;
}

type Ready = { file: string; size: number };
type Job = {
  controller: AbortController;
  state: "preparing" | "ready" | "failed" | "canceled";
  dir?: string;
  ready?: Ready;
  gif?: Ready;
  animation?: boolean;
  message?: string;
  expires: number;
  transfer: boolean;
  attempts: number;
  phase: Stage;
  encodedPercent?: number;
  previewing: number;
  previewAttempts: number;
  maxExpires?: number;
  releaseRequested?: boolean;
  completed?: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

type Track = {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  disposition?: { attached_pic?: number };
};

const SAFE_MP4_PROBE = [
  "-protocol_whitelist",
  "file,pipe",
  "-enable_drefs",
  "0",
  "-use_absolute_path",
  "0",
  "-f",
  "mov",
];

export function inspectVideoProbe(stdout: string) {
  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Track[];
  };
  const duration = Number(data.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0)
    throw new LinkError(
      422,
      "VIDEO_DURATION_UNKNOWN",
      "Couldn't verify the runtime of this video.",
    );
  if (duration > 600)
    throw new LinkError(
      422,
      "VIDEO_DURATION_LIMIT",
      "This video is longer than the 10-minute limit.",
    );
  const tracks = data.streams ?? [];
  const video = tracks.find(
    (t) => t.codec_type === "video" && !t.disposition?.attached_pic,
  );
  const audio = tracks.find((t) => t.codec_type === "audio");
  if (!video)
    throw new LinkError(
      422,
      "VIDEO_TRACK_MISSING",
      "This link didn’t return a video track.",
    );
  return {
    duration,
    videoCompatible: video.codec_name === "h264" && video.pix_fmt === "yuv420p",
    audioCompatible: !audio || audio.codec_name === "aac",
    hasAudio: !!audio,
  };
}

async function probeVideo(file: string, signal: AbortSignal) {
  let stdout: string;
  try {
    ({ stdout } = await runFile(
      "ffprobe",
      [
        "-v",
        "error",
        ...SAFE_MP4_PROBE,
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic",
        "-of",
        "json",
        file,
      ],
      { signal, timeout: 8000, maxBuffer: 16384 },
    ));
  } catch {
    signal.throwIfAborted();
    throw new LinkError(
      422,
      "VIDEO_DURATION_UNKNOWN",
      "Couldn't verify the tracks or runtime of this video.",
    );
  }
  return inspectVideoProbe(stdout);
}

export function encodeProgressReader(
  duration: number,
  report: (percent: number) => void,
) {
  let tail = "";
  let last = -1;
  return (chunk: Buffer | string) => {
    const lines = (tail + chunk.toString()).split("\n");
    tail = (lines.pop() ?? "").slice(-128);
    for (const line of lines) {
      const match = /^out_time_us=(\d+)\r?$/.exec(line);
      if (!match) continue;
      const micros = Number(match[1]);
      if (!Number.isSafeInteger(micros)) continue;
      const next = Math.min(99, Math.floor(micros / (duration * 10_000)));
      if (next > last) {
        last = next;
        report(next);
      }
    }
  };
}

async function normalizeVideo(
  file: string,
  dir: string,
  max: number,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  const input = await probeVideo(file, signal);
  if (input.videoCompatible && input.audioCompatible) return;
  const compatible = join(dir, "compatible.mp4");
  const target = Math.max(
    100,
    Math.min(
      4800,
      Math.floor((max * 8 * 0.88) / (input.duration * 1000)) -
        (input.hasAudio ? 128 : 0),
    ),
  );
  try {
    const encoding = runFile(
      "ffmpeg",
      [
        "-nostdin",
        "-nostats",
        "-stats_period",
        "1",
        "-progress",
        "pipe:1",
        "-v",
        "error",
        "-threads",
        "1",
        ...SAFE_MP4_PROBE,
        "-i",
        file,
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-sn",
        "-dn",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        ...(input.videoCompatible
          ? ["-c:v", "copy"]
          : [
              "-c:v",
              "libx264",
              "-preset",
              // Long VP9 reels can exceed the encode budget on one CPU.
              input.duration > 45 ? "ultrafast" : "veryfast",
              "-crf",
              "22",
              "-profile:v",
              "high",
              "-pix_fmt",
              "yuv420p",
              "-filter_threads",
              "1",
              "-threads:v",
              "1",
              "-vf",
              "scale=trunc(iw/2)*2:trunc(ih/2)*2",
              "-maxrate",
              `${target}k`,
              "-bufsize",
              `${target * 2}k`,
            ]),
        ...(input.audioCompatible
          ? ["-c:a", "copy"]
          : ["-c:a", "aac", "-b:a", "128k", "-ac", "2"]),
        "-tag:v",
        "avc1",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        "-fs",
        String(max + 1),
        compatible,
      ],
      { signal, timeout: 105_000, maxBuffer: 96 * 1024 },
    );
    encoding.child.stdout?.on(
      "data",
      encodeProgressReader(input.duration, onProgress),
    );
    await encoding;
  } catch {
    signal.throwIfAborted();
    throw new LinkError(
      422,
      "VIDEO_PLAYBACK",
      "Couldn't prepare a compatible video and audio file.",
    );
  }
  const info = await stat(compatible);
  if (info.size > max)
    throw new LinkError(
      422,
      "VIDEO_FILE",
      "The compatible MP4 exceeds the file-size limit.",
    );
  const output = await probeVideo(compatible, signal);
  if (
    !output.videoCompatible ||
    !output.audioCompatible ||
    (input.hasAudio && !output.hasAudio) ||
    output.duration < input.duration - Math.max(0.25, input.duration * 0.005)
  )
    throw new LinkError(
      422,
      "VIDEO_PLAYBACK",
      "Couldn't preserve the full video and audio in the compatible export.",
    );
  await rename(compatible, file);
}

async function verifyOutput(dir: string, max: number): Promise<Ready> {
  const file = join(dir, "video.mp4");
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size < 12 || info.size > max)
    throw new LinkError(
      422,
      "VIDEO_FILE",
      `No compatible MP4 within the ${max === VIDEO_MAX ? 100 : 24} MB limit was available.`,
    );
  const handle = await open(file, "r");
  const head = Buffer.alloc(12);
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }
  if (head.toString("ascii", 4, 8) !== "ftyp")
    throw new LinkError(
      422,
      "VIDEO_FORMAT",
      "This video didn’t return a compatible MP4.",
    );
  return { file, size: info.size };
}

async function exportGif(
  mp4: Ready,
  dir: string,
  signal: AbortSignal,
): Promise<Ready | undefined> {
  const file = join(dir, "animation.gif");
  try {
    const source = await probeVideo(mp4.file, signal);
    if (source.duration > GIF_MAX_SECONDS) return;
    await runFile(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-filter_complex_threads",
        "1",
        "-threads",
        "2",
        ...SAFE_MP4_PROBE,
        "-i",
        mp4.file,
        "-filter_complex",
        "[0:v:0]fps=15,scale=w='min(iw,480)':h='min(ih,480)':force_original_aspect_ratio=decrease:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse",
        "-an",
        "-loop",
        "0",
        "-t",
        String(GIF_MAX_SECONDS),
        "-fs",
        String(GIF_MAX_BYTES + 1024 * 1024),
        "-f",
        "gif",
        file,
      ],
      { signal, timeout: 15_000, maxBuffer: 8192, killSignal: "SIGKILL" },
    );
    const { size } = await stat(file);
    if (size < 14 || size > GIF_MAX_BYTES) throw new Error("GIF size");
    const handle = await open(file, "r");
    try {
      const head = Buffer.alloc(6);
      const tail = Buffer.alloc(1);
      await handle.read(head, 0, head.length, 0);
      await handle.read(tail, 0, tail.length, size - 1);
      if (head.toString("ascii") !== "GIF89a" || tail[0] !== 0x3b)
        throw new Error("GIF format");
    } finally {
      await handle.close();
    }
    return { file, size };
  } catch {
    await rm(file, { force: true }).catch(() => undefined);
    return;
  }
}

async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  ready: Ready,
  signal?: AbortSignal,
  inline = false,
  gif = false,
) {
  let start = 0,
    end = ready.size - 1;
  if (req.headers.range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (m && (m[1] || m[2])) {
      if (m[1]) start = Number(m[1]);
      else start = Math.max(0, ready.size - Number(m[2]));
      if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    } else start = -1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > end ||
      start >= ready.size
    ) {
      res.writeHead(416, {
        "Content-Range": `bytes */${ready.size}`,
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
    res.setHeader("Content-Range", `bytes ${start}-${end}/${ready.size}`);
  }
  res.writeHead(req.headers.range ? 206 : 200, {
    "Content-Type": gif ? "image/gif" : "video/mp4",
    "Content-Length": end - start + 1,
    "Cache-Control": "no-store",
    "Content-Disposition": inline
      ? "inline"
      : gif
        ? 'attachment; filename="cropotter-animation.gif"'
        : 'attachment; filename="cropotter-video.mp4"',
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  await pipeline(createReadStream(ready.file, { start, end }), res, { signal });
}

export function createVideoRoute(
  enabled: boolean,
  trustProxy: boolean,
  run = extract,
) {
  let active = false,
    nextGlobal = 0;
  const clients = new Map<string, number>();
  const jobs = new Map<string, Job>();
  const json = (res: ServerResponse, code: number, body: unknown) => {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body));
  };
  const reply = (res: ServerResponse, code: number, message: string) =>
    json(res, code, { message });
  const clean = (dir?: string) =>
    dir
      ? rm(dir, { recursive: true, force: true }).catch(() => undefined)
      : Promise.resolve();
  function expire(id: string, job: Job) {
    clearTimeout(job.timer);
    const delay = Math.max(1, job.expires - Date.now());
    job.timer = setTimeout(() => {
      if (job.transfer || job.previewing) {
        job.expires = Date.now() + TTL;
        expire(id, job);
        return;
      }
      jobs.delete(id);
      void clean(job.dir);
    }, delay);
    job.timer.unref();
  }
  const workdir = () =>
    mkdtemp(join(process.env.CROPOTTER_VIDEO_TMP ?? tmpdir(), "crop-video-"));
  async function prepare(id: string, job: Job, url: URL) {
    const deadline = Date.now() + JOB_TIMEOUT;
    const timer = setTimeout(() => job.controller.abort(), JOB_TIMEOUT);
    try {
      job.dir = await workdir();
      const animation = await run(
        url,
        job.dir,
        job.controller.signal,
        process.env.CROPOTTER_YTDLP ?? "yt-dlp",
        VIDEO_MAX,
        (phase, encodedPercent) => {
          job.phase = phase;
          job.encodedPercent = encodedPercent;
        },
      );
      job.controller.signal.throwIfAborted();
      job.ready = await verifyOutput(job.dir, VIDEO_MAX);
      if (url.hostname === "x.com" && animation) {
        job.animation = true;
        job.phase = "preparing";
        const timeLeft = deadline - Date.now() - 1_000;
        if (timeLeft > 0)
          job.gif = await exportGif(
            job.ready,
            job.dir,
            AbortSignal.any([
              job.controller.signal,
              AbortSignal.timeout(timeLeft),
            ]),
          );
      }
      job.controller.signal.throwIfAborted();
      job.state = "ready";
    } catch (e) {
      if (job.state !== "canceled") {
        job.state = "failed";
        job.message = job.controller.signal.aborted
          ? "This video took too long. Try a shorter public video."
          : e instanceof LinkError
            ? e.message
            : "The video downloader is temporarily unavailable.";
      }
      await clean(job.dir);
      job.dir = undefined;
    } finally {
      clearTimeout(timer);
      active = false;
      job.expires = Date.now() + TTL;
      job.maxExpires = Date.now() + 12 * 60_000;
      expire(id, job);
    }
  }
  const clientIp = (req: IncomingMessage) => {
    const hint = req.headers["x-cropotter-client-ip"];
    return trustProxy && typeof hint === "string" && isIP(hint)
      ? hint
      : (req.socket.remoteAddress ?? "");
  };
  async function reserve(ip: string) {
    const now = Date.now();
    for (const [key, until] of clients) if (until <= now) clients.delete(key);
    const stored = [...jobs.entries()].filter(([, j]) => j.state === "ready");
    const reclaim =
      stored.length >= 2
        ? stored.find(
            ([, j]) =>
              j.completed &&
              !j.transfer &&
              !j.previewing &&
              j.previewAttempts === 0,
          )
        : undefined;
    if (
      active ||
      now < nextGlobal ||
      clients.has(ip) ||
      clients.size >= 4096 ||
      (stored.length >= 2 && !reclaim) ||
      jobs.size >= 32
    )
      throw new LinkError(
        429,
        "VIDEO_BUSY",
        "Video downloader is busy. Wait a moment and try again.",
      );
    active = true;
    nextGlobal = now + 2000;
    clients.set(ip, now + 12000);
    if (reclaim) {
      const [id, job] = reclaim;
      jobs.delete(id);
      clearTimeout(job.timer);
      await clean(job.dir);
    }
  }
  async function startJob(url: URL, ip: string) {
    const id = randomBytes(24).toString("hex");
    await reserve(ip);
    const job: Job = {
      controller: new AbortController(),
      state: "preparing",
      expires: 0,
      transfer: false,
      attempts: 0,
      phase: "checking",
      previewing: 0,
      previewAttempts: 0,
    };
    jobs.set(id, job);
    void prepare(id, job, url);
    return { id };
  }
  const route = async (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? "").split("?")[0];
    if (!enabled)
      return reply(
        res,
        503,
        "Video downloads aren’t available on this server.",
      );
    const ticket =
      /^\/api\/video-jobs\/([a-f0-9]{48})(?:\/(file|preview|lease|gif))?$/.exec(
        path,
      );
    // MCP hands out an expiring bearer download URL. Permit clicking that
    // attachment cross-site, not cross-origin fetches, iframe loads, or jobs.
    const attachmentNavigation =
      req.method === "GET" &&
      ticket?.[2] === "file" &&
      !req.headers.origin &&
      req.headers["sec-fetch-mode"] === "navigate" &&
      req.headers["sec-fetch-dest"] === "document";
    if (
      (req.headers.origin &&
        !["https://", "http://"].some(
          (s) => req.headers.origin === s + req.headers.host,
        )) ||
      (req.headers["sec-fetch-site"] === "cross-site" && !attachmentNavigation)
    )
      return reply(res, 403, "Request not allowed.");
    if (ticket) {
      const [, id, mode] = ticket;
      const job = jobs.get(id);
      if (
        !job ||
        job.releaseRequested ||
        (job.state !== "preparing" &&
          job.expires <= Date.now() &&
          !job.transfer &&
          !job.previewing)
      )
        return reply(res, 404, "This video has expired. Paste the link again.");
      const extend = () => {
        job.expires = Math.min(
          job.maxExpires ?? Date.now() + TTL,
          Date.now() + TTL,
        );
        expire(id, job);
      };
      if (mode === "lease") {
        if (req.method !== "POST" || job.state !== "ready")
          return reply(res, 409, "The preview is not ready.");
        extend();
        res.writeHead(204, { "Cache-Control": "no-store" });
        res.end();
        return;
      }
      if (mode === "file" || mode === "preview" || mode === "gif") {
        const inline = mode === "preview";
        const output = mode === "gif" ? job.gif : job.ready;
        if (mode === "gif" && job.state === "ready" && !output)
          return reply(
            res,
            404,
            "No GIF export is available. Download the MP4 instead.",
          );
        if (req.method !== "GET" && req.method !== "HEAD")
          return reply(res, 405, "Use GET.");
        if (
          job.state !== "ready" ||
          !output ||
          (inline
            ? job.previewing >= 3 || job.previewAttempts >= 64
            : job.transfer || job.attempts >= 8)
        )
          return reply(
            res,
            409,
            "This video is not ready or is already being transferred.",
          );
        const sending = req.method === "GET";
        if (sending) {
          if (inline) {
            job.previewing++;
            job.previewAttempts++;
            extend();
          } else {
            job.transfer = true;
            job.attempts++;
          }
        }
        try {
          await sendFile(
            req,
            res,
            output,
            AbortSignal.timeout(JOB_TIMEOUT),
            inline,
            mode === "gif",
          );
          if (sending && !inline && !req.headers.range) job.completed = true;
        } catch {
          if (!res.destroyed) res.destroy();
        } finally {
          if (sending) {
            if (inline) job.previewing--;
            else job.transfer = false;
            if (job.releaseRequested && !job.transfer && !job.previewing) {
              jobs.delete(id);
              clearTimeout(job.timer);
              await clean(job.dir);
            } else if (!inline) expire(id, job);
          }
        }
        return;
      }
      if (req.method === "DELETE") {
        if (job.state === "preparing") {
          job.state = "canceled";
          job.controller.abort();
        } else if (!job.transfer && !job.previewing) {
          jobs.delete(id);
          clearTimeout(job.timer);
          await clean(job.dir);
        } else job.releaseRequested = true;
        return json(res, 200, { state: job.state });
      }
      if (req.method !== "GET") return reply(res, 405, "Use GET.");
      return json(res, 200, {
        state: job.state,
        animation: job.animation,
        gif: job.gif ? true : undefined,
        phase: job.phase,
        encodedPercent: job.encodedPercent,
        message: job.message,
      });
    }
    if (path !== "/api/video" && path !== "/api/video-jobs")
      return reply(res, 404, "Not found.");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return reply(res, 405, "Use POST.");
    }
    if (
      req.headers["content-type"]?.split(";")[0].trim() !== "application/json"
    )
      return reply(res, 415, "Send a video link as JSON.");
    let dir: string | undefined;
    let ownsSlot = false;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => controller.abort();
    res.once("close", cancel);
    try {
      const bytes: Buffer[] = [];
      let length = 0;
      for await (const c of req) {
        length += c.length;
        if (length > 4096)
          throw new LinkError(413, "VIDEO_BODY", "That link is too long.");
        bytes.push(Buffer.from(c));
      }
      let value: unknown;
      try {
        value = JSON.parse(Buffer.concat(bytes).toString())?.url;
      } catch {
        /* validation below */
      }
      const url = canonicalVideo(typeof value === "string" ? value : "");
      if (path === "/api/video-jobs") {
        const result = await startJob(url, clientIp(req));
        res.off("close", cancel);
        json(res, 202, result);
        return;
      }
      await reserve(clientIp(req));
      ownsSlot = true;
      timeout = setTimeout(cancel, 30_000);
      dir = await workdir();
      await run(
        url,
        dir,
        controller.signal,
        process.env.CROPOTTER_YTDLP ?? "yt-dlp",
        LEGACY_MAX,
      );
      controller.signal.throwIfAborted();
      await sendFile(
        req,
        res,
        await verifyOutput(dir, LEGACY_MAX),
        controller.signal,
      );
    } catch (e) {
      if (e instanceof LinkError) {
        if (e.code === "VIDEO_BUSY") res.setHeader("Retry-After", "12");
        reply(res, e.status, e.message);
      } else if (controller.signal.aborted)
        reply(
          res,
          504,
          "This video took too long. Try a shorter public video.",
        );
      else reply(res, 503, "The video downloader is temporarily unavailable.");
    } finally {
      clearTimeout(timeout);
      res.off("close", cancel);
      await clean(dir);
      if (ownsSlot) active = false;
    }
  };
  return Object.assign(route, {
    start: (value: string, req: IncomingMessage) =>
      startJob(canonicalVideo(value), clientIp(req)),
    status: (id: string) => {
      const job = jobs.get(id);
      if (
        !job ||
        job.releaseRequested ||
        (job.state !== "preparing" && job.expires <= Date.now())
      )
        return { status: "expired" as const };
      return {
        status: job.state,
        phase: job.phase,
        ...(job.encodedPercent === undefined
          ? {}
          : { progressPercent: job.encodedPercent }),
        ...(job.message ? { message: job.message } : {}),
        ...(job.state === "ready" && job.ready
          ? {
              bytes: job.ready.size,
              expiresAt: new Date(job.expires).toISOString(),
            }
          : {}),
      };
    },
  });
}
