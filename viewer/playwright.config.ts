import { defineConfig } from "@playwright/test";

// `npm run test:visual` starts the Vite dev server itself (or reuses one that
// is already running on the same port).
export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  use: {
    baseURL: "http://127.0.0.1:5173",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port 5173 --strictPort",
    url: "http://127.0.0.1:5173/",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
