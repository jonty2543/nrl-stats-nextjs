import type { NextConfig } from "next";
import { LEGACY_REDIRECTS } from "./src/lib/site/legacy-redirects";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/*": ["./data/snapshots/*.json.gz"],
  },
  async redirects() {
    return LEGACY_REDIRECTS.map(({ source, destination }) => ({ source, destination, permanent: true }));
  },
};

export default nextConfig;
