import { describe, expect, it } from "vitest";
import { allowedVideoHost, canonicalVideo } from "../server/video.js";
describe("video URL scope", () => {
  it.each([
    [
      "https://youtu.be/BaW_jenozKc?t=20",
      "https://www.youtube.com/watch?v=BaW_jenozKc",
    ],
    [
      "https://www.youtube.com/watch?v=BaW_jenozKc&list=anything",
      "https://www.youtube.com/watch?v=BaW_jenozKc",
    ],
    [
      "https://www.instagram.com/reel/ABCD/?igsh=tracking",
      "https://www.instagram.com/reel/ABCD/",
    ],
    ["https://www.facebook.com/reel/123", "https://www.facebook.com/reel/123"],
    ["https://vm.tiktok.com/ZMfoo/?secret=1", "https://vm.tiktok.com/ZMfoo/"],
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
  ])("rejects %s", (url) => expect(() => canonicalVideo(url)).toThrow());
  it("limits outgoing hosts to platform domains", () => {
    expect(allowedVideoHost("edge.googlevideo.com")).toBe(true);
    expect(allowedVideoHost("notgooglevideo.com")).toBe(false);
    expect(allowedVideoHost("googlevideo.com.internal")).toBe(false);
    expect(allowedVideoHost("169.254.169.254")).toBe(false);
  });
});

import { createVideoRoute } from "../server/video.js";
import { createServer } from "node:http";
import { writeFile, stat } from "node:fs/promises";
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
    const endpoint = `http://127.0.0.1:${port}`;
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
