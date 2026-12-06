import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { expect, it } from "vitest";
import { createVideoRoute } from "../server/video.js";
import { createVideoMcpRoute } from "../server/video-mcp.js";

it.each(["legacy", "auto"] as const)(
  "prepares and downloads MP4 using the real MCP SDK (%s)",
  async (mode) => {
    const fixture = Buffer.from("1234ftypisom0000");
    let runs = 0;
    const video = createVideoRoute(true, false, async (_url, dir) => {
      runs++;
      await writeFile(join(dir, "video.mp4"), fixture);
    });
    const mcp = createVideoMcpRoute(video, true);
    const server = createServer((req, res) => {
      void (req.url === "/mcp" ? mcp(req, res) : video(req, res));
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const endpoint = new URL(base + "/mcp");
    const client = new Client(
      { name: "cropotter-test", version: "1.0.0" },
      { versionNegotiation: { mode } },
    );
    let jobUrl: string | undefined;
    try {
      await client.connect(new StreamableHTTPClientTransport(endpoint));
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "cropotter_video_download",
        "cropotter_video_status",
      ]);
      const call = (name: string, args: Record<string, unknown>) =>
        client.callTool({ name, arguments: args });
      const rejected = await call("cropotter_video_download", {
        url: "https://example.invalid/video.mp4",
      });
      expect(rejected).toMatchObject({ isError: true });
      expect(runs).toBe(0);
      const start = await call("cropotter_video_download", {
        url: "https://youtu.be/BaW_jenozKc",
      });
      expect(start).not.toHaveProperty("isError", true);
      const { ticket } = start.structuredContent as { ticket: string };
      expect(ticket).toMatch(/^[a-f0-9]{48}$/);
      jobUrl = base + "/api/video-jobs/" + ticket;
      const other = await fetch(base + "/api/video-jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: "https://youtu.be/BaW_jenozKc" }),
      });
      expect(other.status).toBe(429);
      expect(other.headers.get("retry-after")).toBe("12");
      const status = () => call("cropotter_video_status", { ticket });
      await expect
        .poll(async () => (await status()).structuredContent)
        .toMatchObject({ status: "ready" });
      const ready = await status();
      expect(ready.structuredContent).toMatchObject({
        downloadUrl: "https://cropotter.com/api/video-jobs/" + ticket + "/file",
        bytes: fixture.length,
        mimeType: "video/mp4",
      });
      expect(ready.content).toContainEqual(
        expect.objectContaining({
          type: "resource_link",
          name: "cropotter-video.mp4",
        }),
      );
      const downloaded = await fetch(jobUrl + "/file");
      expect(downloaded.headers.get("content-type")).toBe("video/mp4");
      expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(fixture);
      const denied = await fetch(endpoint, {
        method: "POST",
        headers: {
          origin: "https://other.example",
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(denied.status).toBe(403);
      const large = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: " ".repeat(8193),
      });
      expect(large.status).toBe(413);
      // A real browser supplies these Fetch Metadata headers when following
      // an agent's fallback link. Node's fetch owns Sec-Fetch-Mode itself.
      const crossSite = async (
        path: string,
        modeHeader: string,
        dest: string,
        method = "GET",
      ) => {
        const { request } = await import("node:http");
        return new Promise<number | undefined>((resolve, reject) => {
          const req = request(
            path,
            {
              method,
              headers: {
                "Sec-Fetch-Site": "cross-site",
                "Sec-Fetch-Mode": modeHeader,
                "Sec-Fetch-Dest": dest,
              },
            },
            (res) => {
              res.resume();
              res.on("end", () => resolve(res.statusCode));
            },
          );
          req.once("error", reject).end();
        });
      };
      expect(await crossSite(jobUrl + "/file", "navigate", "document")).toBe(
        200,
      );
      expect(await crossSite(jobUrl + "/file", "cors", "empty")).toBe(403);
      expect(await crossSite(jobUrl + "/file", "navigate", "iframe")).toBe(403);
      expect(await crossSite(jobUrl + "/preview", "navigate", "document")).toBe(
        403,
      );
      expect(
        await crossSite(
          base + "/api/video-jobs",
          "navigate",
          "document",
          "POST",
        ),
      ).toBe(403);
      expect(runs).toBe(1);
    } finally {
      if (jobUrl) await fetch(jobUrl, { method: "DELETE" });
      await client.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
