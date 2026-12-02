import type { NextConfig } from "next";
import { execSync } from "node:child_process";

let commitSha = process.env.NEXT_PUBLIC_COMMIT_SHA?.trim();
if (!commitSha) {
  try { commitSha = execSync("git rev-parse --short=7 HEAD", { encoding: "utf8" }).trim(); } catch { commitSha = "dev"; }
}

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_COMMIT_SHA: commitSha },
  output: "export",
  images: {
    unoptimized: true,
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
};

export default nextConfig;
