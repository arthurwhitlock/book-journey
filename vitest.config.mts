import { defineConfig } from "vitest/config";

// `npm test` runs these after the plain node tests (*.test.mjs).
export default defineConfig({
  test: { include: ["convex/**/*.test.ts", "src/**/*.test.ts"] },
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
});
