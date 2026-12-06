import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { createVideoRoute } from "./video.js";
import { LinkError } from "./url-policy.js";

const PUBLIC = "https://cropotter.com";
const BODY_MAX = 8192;
const TRANSIENT_HEADERS = [
  "accept",
  "content-type",
  "mcp-protocol-version",
  "mcp-session-id",
  "mcp-method",
  "mcp-name",
  "mcp-client-name",
  "mcp-client-version",
  "mcp-client-capabilities",
] as const;

export function createVideoMcpRoute(
  video: Pick<ReturnType<typeof createVideoRoute>, "start" | "status">,
  enabled: boolean,
) {
  let active = 0;
  const mcp = createMcpHandler(
    ({ requestInfo }) => {
      const requester = requestInfo?.headers.get("x-cropotter-adapter-key");
      // The synthetic request belongs to this adapter, not to the caller.
      const owner = requester ? requestOwners.get(requester) : undefined;
      if (!owner) throw Error("Missing request context");
      const server = new McpServer({
        name: "CropOtter Video",
        version: "1.0.0",
      });
      server.registerTool(
        "cropotter_video_download",
        {
          title: "Prepare a public video MP4",
          description:
            "Start one download for a supported public video link you have permission to save. No login or private content. Up to 100 MB and 10 minutes. Call cropotter_video_status with the returned ticket until ready, then promptly fetch and attach the MP4, or give the user its temporary direct download URL. Do not restart a pending job.",
          inputSchema: z.object({ url: z.string().min(1).max(2048) }).strict(),
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
          },
        },
        async ({ url }) => {
          try {
            const { id } = await video.start(url, owner);
            return result({
              status: "preparing",
              ticket: id,
              pollAfterSeconds: 3,
            });
          } catch (error) {
            if (error instanceof LinkError) {
              return result(
                {
                  status: error.status === 429 ? "busy" : "error",
                  code: error.code,
                  message: error.message,
                  ...(error.status === 429 ? { retryAfterSeconds: 12 } : {}),
                },
                true,
              );
            }
            return result(
              {
                status: "error",
                message: "The downloader is temporarily unavailable.",
              },
              true,
            );
          }
        },
      );
      server.registerTool(
        "cropotter_video_status",
        {
          title: "Check a CropOtter video download",
          description:
            "Check the opaque ticket from cropotter_video_download. Wait at least pollAfterSeconds between checks. Once ready, fetch downloadUrl promptly and attach its MP4. If your host cannot attach files, return that direct URL and expiration; never claim to have attached a file if you did not.",
          inputSchema: z
            .object({ ticket: z.string().regex(/^[a-f0-9]{48}$/) })
            .strict(),
          annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ ticket }) => {
          const status = video.status(ticket);
          if (status.status === "ready" && "bytes" in status) {
            const downloadUrl = `${PUBLIC}/api/video-jobs/${ticket}/file`;
            const file = {
              ...status,
              downloadUrl,
              filename: "cropotter-video.mp4",
              mimeType: "video/mp4",
            };
            return {
              content: [
                { type: "text" as const, text: JSON.stringify(file) },
                {
                  type: "resource_link" as const,
                  uri: downloadUrl,
                  name: file.filename,
                  mimeType: file.mimeType,
                  size: status.bytes,
                },
              ],
              structuredContent: file,
            };
          }
          return result(
            {
              ...status,
              ...(status.status === "preparing" ? { pollAfterSeconds: 3 } : {}),
              ...(status.status === "expired"
                ? {
                    message:
                      "This video expired. Start a new job if still needed.",
                  }
                : {}),
            },
            status.status !== "preparing",
          );
        },
      );
      return server;
    },
    { legacy: "stateless", maxRequestBodySize: BODY_MAX },
  );
  let sequence = 0;
  const requestOwners = new Map<string, IncomingMessage>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Cache-Control", "no-store");
    if (!enabled) return fail(res, 503, "Video downloads are unavailable.");
    if (
      (req.headers.origin && req.headers.origin !== PUBLIC) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return fail(res, 403, "Origin not allowed.");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return fail(res, 405, "Use Streamable HTTP POST.");
    }
    if (
      req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
      "application/json"
    )
      return fail(res, 415, "Send a JSON-RPC request.");
    if (Number(req.headers["content-length"]) > BODY_MAX)
      return fail(res, 413, "Request is too large.");
    if (active >= 32) {
      res.setHeader("Retry-After", "3");
      return fail(res, 429, "The endpoint is busy.");
    }
    active++;
    const key = String(++sequence);
    const abort = new AbortController();
    const close = () => abort.abort();
    res.once("close", close);
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      // Leave the response socket open long enough to return 413.
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > BODY_MAX) return fail(res, 413, "Request is too large.");
        chunks.push(Buffer.from(chunk));
      }
      if (res.destroyed) return;
      const headers = new Headers();
      for (const name of TRANSIENT_HEADERS) {
        const value = req.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      headers.set("x-cropotter-adapter-key", key);
      requestOwners.set(key, req);
      const response = await mcp.fetch(
        new Request(`${PUBLIC}/mcp`, {
          method: "POST",
          headers,
          body: Buffer.concat(chunks),
          signal: abort.signal,
        }),
      );
      if (res.destroyed) return;
      for (const [name, value] of response.headers) res.setHeader(name, value);
      res.setHeader("Cache-Control", "no-store");
      res.statusCode = response.status;
      if (!response.body) return res.end();
      const reader = response.body.getReader();
      const stream = Readable.from(
        (async function* () {
          try {
            for (;;) {
              const next = await reader.read();
              if (next.done) return;
              yield next.value;
            }
          } finally {
            await reader.cancel().catch(() => undefined);
            reader.releaseLock();
          }
        })(),
      );
      await pipeline(stream, res, {
        signal: abort.signal,
      });
    } catch {
      if (!res.headersSent && !res.destroyed)
        fail(res, 500, "MCP request failed.");
    } finally {
      requestOwners.delete(key);
      res.off("close", close);
      active--;
    }
  };
}

function result(data: object, isError = false) {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

function fail(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message },
      id: null,
    }),
  );
}
