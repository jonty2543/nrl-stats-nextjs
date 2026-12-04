"use client";

import { usePathname } from "next/navigation";
import { SectionTabs } from "@/components/site/ui";

const TABS = [
  { label: "Overview", href: "/fantasy" },
  { label: "Players", href: "/fantasy/players" },
  { label: "Draft", href: "/fantasy/draft" },
  { label: "My team", href: "/fantasy/my-team" },
  { label: "Analysis", href: "/fantasy/analysis" },
];

export function FantasyTabs() {
  const pathname = usePathname() ?? "/fantasy";
  return (
    <SectionTabs
      label="Fantasy tools"
      tabs={TABS.map((tab) => ({ ...tab, active: pathname === tab.href }))}
    />
  );
}
