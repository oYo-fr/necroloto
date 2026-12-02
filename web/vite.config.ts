import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
import { mockApi } from "./dev/mock-api.js";

// `npm run web:dev` serves the Mini App with a fake API (see dev/mock-api.ts),
// so the interface can be worked on outside Telegram.
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  plugins: [preact(), ...(command === "serve" ? [mockApi()] : [])],
  build: { outDir: "dist", emptyOutDir: true },
}));
