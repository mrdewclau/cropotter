import { defineConfig } from "vite";
import { randomUUID } from "node:crypto";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
export default defineConfig(({ command }) => {
  const release = command === "build" ? randomUUID() : "";
  return {
    root: fileURLToPath(new URL("./", import.meta.url)),
    plugins: [
      react(),
      {
        name: "cropotter-release",
        apply: "build",
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "release.json",
            source: JSON.stringify({ release }),
          });
        },
      },
    ],
    define: { __CROPOTTER_RELEASE__: JSON.stringify(release) },
    server: {
      host: "127.0.0.1",
      port: 4174,
      strictPort: true,
      proxy: { "/api": "http://127.0.0.1:8080" },
    },
    build: {
      outDir: "dist/client",
      target: ["es2020", "safari16"],
      sourcemap: false,
      chunkSizeWarningLimit: 1800,
    },
  };
});
