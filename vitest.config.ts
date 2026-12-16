import { defineConfig } from "vitest/config";

export default defineConfig({
  // __DEFAULT_KEYS__ jest wstrzykiwany przy buildzie (vite.config) — w testach pusty.
  define: { __DEFAULT_KEYS__: "{}" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.mjs"],
    // Ochrona I/O USB 3.0 i 8 GB RAM na docelowej stacji roboczej
    maxWorkers: 2,
    minWorkers: 1,
  },
});
