import type { NextConfig } from "next";
import { config } from "dotenv";

// Settings live in ./.env (written by npm run setup, shared with the CLI and the worker).
config({ path: ".env", quiet: true });

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  serverExternalPackages: ["unpdf", "mammoth", "playwright", "playwright-core"],
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
    proxyClientMaxBodySize: "12mb",
  },
};

export default nextConfig;
