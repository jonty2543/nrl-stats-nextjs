import type { Metadata } from "next";
import { PageHeader, SitePage } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Matches — Short Side NRL",
  description: "NRL fixtures and results by round, with predicted lineups, injuries and model predictions.",
};

export default function MatchesLayout({ children }: { children: React.ReactNode }) {
  return (
    <SitePage className="matches-page">
      <PageHeader title="Matches" description="Fixtures and results by round, with team lists, injuries and Short Side predictions." />
      {children}
    </SitePage>
  );
}
