import type { NextConfig } from "next";

// GITHUB_PAGES=true → static export (no server) served under BASE_PATH, e.g. /gymProduct-sample.
const isPages = process.env.GITHUB_PAGES === "true";
const basePath = process.env.BASE_PATH ?? "";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: isPages ? "export" : "standalone",
  basePath,
  trailingSlash: isPages,
  images: { unoptimized: true },
};

export default nextConfig;
