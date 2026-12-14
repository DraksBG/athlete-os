import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "happy-dom",
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{test,spec}.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@athleteos/schemas/ingest": path.resolve(
        __dirname,
        "../../packages/schemas/src/ingest/index.ts",
      ),
      "@athleteos/schemas/profile": path.resolve(
        __dirname,
        "../../packages/schemas/src/profile/index.ts",
      ),
      "@athleteos/schemas": path.resolve(__dirname, "../../packages/schemas/src/index.ts"),
    },
  },
});
