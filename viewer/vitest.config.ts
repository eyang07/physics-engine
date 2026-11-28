import { defineConfig } from "vitest/config";

// Unit tests for pure viewer modules (the plot kit). Playwright owns tests/.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
