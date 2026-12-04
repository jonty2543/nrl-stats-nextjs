import { SitePage } from "@/components/site/ui";

// Pages kept from the old dashboard (AI, articles, about) that are not in the main navigation.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <SitePage>{children}</SitePage>;
}
