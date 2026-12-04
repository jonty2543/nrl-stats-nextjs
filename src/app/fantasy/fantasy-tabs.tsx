"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { SectionTabs } from "@/components/site/ui";

const TABS = [
  { label: "Players", view: "players" },
  { label: "Draft", view: "draft" },
  { label: "My team", view: "my-team" },
  { label: "Analysis", view: "analysis" },
];

export function FantasyTabs() {
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get("view") ?? (params.get("analytics") === "1" ? "analysis" : "players");
  const view = pathname?.startsWith("/fantasy/player/") ? "players" : TABS.some((tab) => tab.view === requested) ? requested : "players";
  return <SectionTabs label="Fantasy tools" tabs={TABS.map((tab) => ({
    label: tab.label,
    href: tab.view === "players" ? "/fantasy" : `/fantasy?view=${tab.view}`,
    active: tab.view === view,
  }))} />;
}
