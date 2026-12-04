import { SitePage } from "@/components/site/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <SitePage>{children}</SitePage>;
}
