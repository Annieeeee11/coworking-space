import type { NextConfig } from "next";

// Static export: `next build` writes plain HTML/JS/CSS to out/, which the Go
// server embeds and serves (see scripts/copy-web.mjs at the repo root).
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
