import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  env: {
    NEXT_PUBLIC_BUILD_COMMIT: (process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || "dev").slice(0, 7),
  },
  images: {
    unoptimized: true,
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
};

export default nextConfig;
