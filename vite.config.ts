import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Production builds are served from https://lipsumar.github.io/crochet-ide/
// (GitHub Pages project site); `vite preview` mirrors that. The dev server
// stays at "/". Override with
// BASE_PATH (e.g. BASE_PATH=/ for hosting at a domain root later).
const PAGES_BASE = "/crochet-ide/";

export default defineConfig(({ command, isPreview }) => ({
  base: process.env.BASE_PATH ?? (command === "build" || isPreview ? PAGES_BASE : "/"),
  plugins: [react()],
  test: {
    include: ["src/**/*.test.ts"],
  },
}));
