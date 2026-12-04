import { Suspense } from "react";
import type { Metadata } from "next";
import { SitePage } from "@/components/site/ui";
import { FantasyTabs } from "./fantasy-tabs";

export const metadata: Metadata = {
  title: "Fantasy — Short Side NRL",
  description: "NRL fantasy projections, prices, breakevens, draft rankings and team tools.",
};

export default function FantasyLayout({ children }: { children: React.ReactNode }) {
  return (
    <SitePage className="fantasy-page">
      <Suspense><FantasyTabs /></Suspense>
      {children}
    </SitePage>
  );
}
