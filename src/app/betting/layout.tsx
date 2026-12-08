import type { Metadata } from "next";
import { PageHeader, SitePage } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Betting — Short Side NRL",
  description: "Short Side model prices for try scorers, totals, margins and player markets against bookmaker odds.",
};

export default function BettingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SitePage className="betting-page">
      <PageHeader title="Betting" />
      {children}
    </SitePage>
  );
}
