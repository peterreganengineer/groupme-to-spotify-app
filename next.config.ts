import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Spotify rejects localhost redirect URIs, so local dev runs on 127.0.0.1,
  // which the dev server otherwise treats as a cross-origin host.
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "i.scdn.co" },
      { protocol: "https", hostname: "i.groupme.com" },
    ],
  },
  turbopack: {
    // Pin the root so a stray lockfile in a parent folder isn't picked up.
    root: path.resolve(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
