import { SitePage } from "@/components/site/ui";

export default function BillingLayout({ children }: { children: React.ReactNode }) {
  return <SitePage className="billing-page">{children}</SitePage>;
}
