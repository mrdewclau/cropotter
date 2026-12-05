import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readdir, rm, stat } from "node:fs/promises";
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

const MAX = 24 * 1024 * 1024;
export function canonicalVideo(value: string): URL {
  try {
    if (value.length > 2048) throw Error();
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port)
      throw Error();
    const h = u.hostname;
    const p = u.pathname;
    if (
      ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(
        h,
      )
    ) {
      const id =
        h === "youtu.be"
          ? /^\/([\w-]+)\/?$/.exec(p)?.[1]
          : p === "/watch"
            ? u.searchParams.get("v")
            : /^\/(?:shorts|live)\/([\w-]+)\/?$/.exec(p)?.[1];
      if (id && /^[\w-]{11}$/.test(id))
        return new URL(`https://www.youtube.com/watch?v=${id}`);
    }
    if (
      ["instagram.com", "www.instagram.com"].includes(h) &&
      /^\/(?:reel|reels|p|tv)\/[\w-]+\/?$/.test(p)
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
    if (
      ["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(h) &&
      /^\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+)\/?$/.test(p)
    )
      return new URL("https://www.tiktok.com" + p);
  } catch {
    /* Give all malformed links the same message. */
  }
  throw new LinkError(
    400,
    "VIDEO_URL",
    "Paste a public video link from YouTube, TikTok, Instagram or Facebook.",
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
export function allowedVideoHost(host: string): boolean {
  return suffixes.some((s) => host === s || host.endsWith("." + s));
}

async function proxy() {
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
      if (!host || !allowedVideoHost(host)) throw Error();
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
        if (received > MAX + 8 * 1024 * 1024) close();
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

async function extract(
  url: URL,
  dir: string,
  signal: AbortSignal,
  executable: string,
) {
  const gateway = await proxy();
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
          "youtube,youtube:tab,instagram.*,facebook.*,tiktok.*",
          "--proxy",
          gateway.url,
          "--socket-timeout",
          "7",
          "--retries",
          "0",
          "--extractor-retries",
          "0",
          "--match-filters",
          "!is_live & !was_live & duration <= 600",
          "--format",
          [
            "b[ext=mp4][protocol=https][height<=720]",
            "b[ext=mp4][protocol=https][width<=720]",
            "bv[ext=mp4][protocol=https][height<=720]+ba[ext=m4a][protocol=https]",
            "bv[ext=mp4][protocol=https][width<=720]+ba[ext=m4a][protocol=https]",
            "b[ext=mp4][protocol=m3u8_native][height<=720]",
            "b[ext=mp4][protocol=m3u8_native][width<=720]",
          ].join("/"),
          "--downloader",
          "m3u8:native",
          "--merge-output-format",
          "mp4",
          "--postprocessor-args",
          "ffmpeg_i:-protocol_whitelist file,pipe",
          "--max-filesize",
          String(MAX),
          "--no-cache-dir",
          "--no-mtime",
          "--no-part",
          "--output",
          "video.%(ext)s",
          "--",
          url.href,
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
          stdio: "ignore",
          detached: true,
        },
      );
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
            if (size > 60 * 1024 * 1024) kill();
          })
          .catch(() => kill());
      }, 150);
      child.once("error", reject);
      child.once("close", (code) => {
        clearInterval(interval);
        signal.removeEventListener("abort", kill);
        if (code === 0 && !signal.aborted) resolve();
        else
          reject(
            new LinkError(
              422,
              "VIDEO_UNAVAILABLE",
              "Couldn't download this video. It may be unavailable, restricted, or over the size limit.",
            ),
          );
      });
    });
  } finally {
    gateway.close();
  }
}

export function createVideoRoute(
  enabled: boolean,
  trustProxy: boolean,
  run = extract,
) {
  let active = false;
  let nextGlobal = 0;
  const clients = new Map<string, number>();
  const reply = (res: ServerResponse, code: number, message: string) => {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ message }));
  };
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (!enabled)
      return reply(
        res,
        503,
        "Video downloads aren’t available on this server.",
      );
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return reply(res, 405, "Use POST.");
    }
    if (
      (req.headers.origin &&
        !["https://", "http://"].some(
          (s) => req.headers.origin === s + req.headers.host,
        )) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return reply(res, 403, "Request not allowed.");
    if (
      req.headers["content-type"]?.split(";")[0].trim() !== "application/json"
    )
      return reply(res, 415, "Send a video link as JSON.");
    let url: URL;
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
      url = canonicalVideo(typeof value === "string" ? value : "");
      const now = Date.now();
      const hint = req.headers["x-cropotter-client-ip"];
      const ip =
        trustProxy && typeof hint === "string" && isIP(hint)
          ? hint
          : (req.socket.remoteAddress ?? "");
      for (const [key, until] of clients) if (until <= now) clients.delete(key);
      if (
        active ||
        now < nextGlobal ||
        clients.has(ip) ||
        clients.size >= 4096
      ) {
        res.setHeader("Retry-After", "12");
        return reply(
          res,
          429,
          "Video downloader is busy. Wait a moment and try again.",
        );
      }
      active = ownsSlot = true;
      nextGlobal = now + 2000;
      clients.set(ip, now + 12000);
      timeout = setTimeout(cancel, 30_000);
      dir = await mkdtemp(
        join(process.env.CROPOTTER_VIDEO_TMP ?? tmpdir(), "crop-video-"),
      );
      await run(
        url,
        dir,
        controller.signal,
        process.env.CROPOTTER_YTDLP ?? "yt-dlp",
      );
      controller.signal.throwIfAborted();
      const file = join(dir, "video.mp4");
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || info.size < 12 || info.size > MAX)
        throw new LinkError(
          422,
          "VIDEO_FILE",
          "No MP4 under 24 MB was available for this video.",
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
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": info.size,
        "Content-Disposition": 'attachment; filename="cropotter-video.mp4"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      await pipeline(createReadStream(file), res, {
        signal: controller.signal,
      });
    } catch (e) {
      if (e instanceof LinkError) reply(res, e.status, e.message);
      else if (controller.signal.aborted)
        reply(
          res,
          504,
          "This video took too long. Try a shorter public video.",
        );
      else reply(res, 503, "The video downloader is temporarily unavailable.");
    } finally {
      clearTimeout(timeout);
      res.off("close", cancel);
      if (dir)
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      if (ownsSlot) active = false;
    }
  };
}
