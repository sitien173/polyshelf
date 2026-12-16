import { resolve } from "node:path";
import type { NextConfig } from "next";

const root = resolve(import.meta.dirname);

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: root,
  turbopack: { root },
};

export default nextConfig;
