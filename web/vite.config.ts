import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";
import { mockApi } from "./dev/mock-api.js";

/** This build's version: the Mini App compares it with /version.json to reload when out of date. */
const VERSION = new Date().toISOString();

/** Publishes the build's version next to the app, as /version.json. */
function versionFile(): Plugin {
  return {
    name: "version-file",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: VERSION }) });
    },
  };
}

// `npm run web:dev` serves the Mini App with a fake API (see dev/mock-api.ts),
// so the interface can be worked on outside Telegram.
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  plugins: [preact(), versionFile(), ...(command === "serve" ? [mockApi()] : [])],
  define: { __APP_VERSION__: JSON.stringify(command === "serve" ? "dev" : VERSION) },
  build: { outDir: "dist", emptyOutDir: true },
}));
