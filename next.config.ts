import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@resvg/resvg-js"],
  outputFileTracingIncludes: {
    "/api/chart": ["./assets/fonts/Geist-*.ttf"],
  },
};

export default nextConfig;
