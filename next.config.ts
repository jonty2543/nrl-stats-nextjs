import type { NextConfig } from "next";
import { LEGACY_REDIRECTS } from "./src/lib/site/legacy-redirects";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@resvg/resvg-js"],
  outputFileTracingIncludes: {
    "/*": ["./data/snapshots/*.json.gz"],
    "/api/chart": ["./assets/fonts/Geist-*.ttf", "./public/player-silhouette.svg", "./nrl_archetypes/*_cluster_plot_*.html"],
  },
  async redirects() {
    return LEGACY_REDIRECTS.map(({ source, destination }) => ({ source, destination, permanent: true }));
  },
};

export default nextConfig;
