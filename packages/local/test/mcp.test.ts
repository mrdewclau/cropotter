import { fileURLToPath } from "node:url";
import { it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mkdtemp, realpath, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";

it.each(["legacy", "auto"] as const)(
  "real SDK %s stdio client converts synthetic PDF and reads only generated instance resources",
  async (mode) => {
    const dir = await mkdtemp(join(await realpath(tmpdir()), "cropotter-mcp-"));
    const client = new Client(
        { name: "cropotter-integration", version: "1.0.0" },
        { versionNegotiation: { mode } },
      ),
      transport = new StdioClientTransport({
        command: process.execPath,
        args: [
          fileURLToPath(new URL("../dist/mcp.mjs", import.meta.url)),
          "--workspace",
          dir,
        ],
        stderr: "pipe",
      });
    let stderr = "";
    transport.stderr?.on("data", (chunk) => (stderr += chunk.toString()));
    try {
      await client.connect(transport);
      expect(client.getNegotiatedProtocolVersion()).toBe(
        mode === "auto" ? "2026-07-28" : "2025-11-25",
      );
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "cropotter_analyze",
        "cropotter_convert",
        "cropotter_fit_to_size",
      ]);
      expect(tools[0].annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(tools[1].annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      });
      expect(tools.every((t) => Boolean(t.title))).toBe(true);
      const photo = createCanvas(40, 40);
      photo.getContext("2d").fillRect(0, 0, 40, 40);
      await writeFile(join(dir, "source.png"), await photo.encode("png"));
      const fit = await client.callTool({
        name: "cropotter_fit_to_size",
        arguments: {
          input: "source.png",
          output: "result.webp",
          format: "webp",
        },
      });
      expect(fit.isError, JSON.stringify(fit)).not.toBe(true);
      expect(fit.structuredContent).toMatchObject({
        status: "complete",
        mimeType: "image/webp",
      });
      expect(
        (await readFile(join(dir, "result.webp"))).toString("ascii", 8, 12),
      ).toBe("WEBP");

      const alreadyFits = await client.callTool({
        name: "cropotter_fit_to_size",
        arguments: {
          input: "source.png",
          output: "unchanged.png",
          maxBytes: 1000,
        },
      });
      expect(alreadyFits.structuredContent).toMatchObject({
        sourcePreserved: true,
      });
      expect(await readFile(join(dir, "unchanged.png"))).toEqual(
        await readFile(join(dir, "source.png")),
      );
      const input = join(dir, "test-label.pdf");
      await writeFile(
        input,
        await readFile(
          new URL("../../../apps/web/public/sample-label.pdf", import.meta.url),
        ),
      );
      const analysis = await client.callTool({
        name: "cropotter_analyze",
        arguments: {
          input,
        },
      });
      expect(analysis.isError).not.toBe(true);
      expect(
        (analysis.structuredContent as { analysis: { status: string } })
          .analysis.status,
      ).toBe("ready");
      const result = await client.callTool({
        name: "cropotter_convert",
        arguments: {
          input,
          out: join(dir, "output"),
          formats: ["pdf", "png", "zip"],
          name: "agent",
          dpi: 300,
        },
      });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      const data = result.structuredContent as {
        status: string;
        artifacts: { uri: string; path: string; sha256: string }[];
      };
      expect(data.status).toBe("ready");
      expect(data.artifacts).toHaveLength(4);
      const artifact = data.artifacts[0];
      const resource = await client.readResource({ uri: artifact.uri });
      const contents = resource.contents[0];
      expect("blob" in contents).toBe(true);
      const bytes = Buffer.from((contents as { blob: string }).blob, "base64");
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        artifact.sha256,
      );
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
      // The output file is caller-owned. Replacing it must never grant a read of replacement data.
      await writeFile(artifact.path, "replaced-file-private-content");
      const stillOriginal = await client.readResource({ uri: artifact.uri });
      expect(
        Buffer.from(
          (stillOriginal.contents[0] as { blob: string }).blob,
          "base64",
        ),
      ).toEqual(bytes);
      await expect(
        client.readResource({ uri: "file:///etc/passwd" }),
      ).rejects.toThrow();
      await expect(
        client.readResource({
          uri: "cropotter://artifacts/unregistered/private.pdf",
        }),
      ).rejects.toThrow();
      const second = new Client({ name: "other-instance", version: "1.0.0" });
      try {
        await second.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: [fileURLToPath(new URL("../dist/mcp.mjs", import.meta.url))],
            stderr: "pipe",
          }),
        );
        await expect(
          second.readResource({ uri: artifact.uri }),
        ).rejects.toThrow();
      } finally {
        await second.close();
      }
      expect(stderr).not.toContain("CROPSHIP");
      expect(await readFile(artifact.path, "utf8")).toBe(
        "replaced-file-private-content",
      );
    } finally {
      await client.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
