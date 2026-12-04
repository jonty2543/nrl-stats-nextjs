import { SitePage } from "@/components/site/ui";

export default function StatsLayout({ children }: { children: React.ReactNode }) {
  return <SitePage className="stats-page">{children}</SitePage>;
}
