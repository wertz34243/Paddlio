import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";

const buildCommit = process.env.VERCEL_GIT_COMMIT_SHA
  ?? process.env.GITHUB_SHA
  ?? execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();

export default defineConfig({
  plugins: [react()],
  define: {
    __ADOPTION_HOST__: JSON.stringify(process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "release/dev-adoption-20261210" ? process.env.VERCEL_URL ?? "" : ""),
    __ADOPTION_REVISION__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA ?? ""),
    __BUILD_COMMIT__: JSON.stringify(buildCommit.slice(0, 8)),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          supabase: ["@supabase/supabase-js"],
        },
      },
    },
  },
});
