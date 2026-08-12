import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.9.168", "127.0.0.1", "localhost"],
  transpilePackages: ["@agenthub/agent-os", "@agenthub/db", "@agenthub/shared", "@agenthub/storage"],
  turbopack: {
    root: path.resolve(process.cwd(), "../..")
  },
  experimental: {
    serverActions: { bodySizeLimit: "12mb" }
  }
};

export default nextConfig;
