import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Multi-page build: the analytical-mechanics workbench (index.html) and the
// cinematic black-hole exploration demo (blackhole.html) share one Vite app.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        blackhole: fileURLToPath(new URL("./blackhole.html", import.meta.url)),
      },
    },
  },
});
