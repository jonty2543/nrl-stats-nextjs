"use client";

import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select } from "@/components/ui/select";
import { StatsFilterBar } from "./stats-filter-bar";
import type { ReactNode } from "react";

interface TeamSelectorsProps {
  teamList: string[];
  team1: string;
  onTeam1Change: (t: string) => void;
  team1Perspective: "For" | "Against";
  onTeam1PerspectiveChange: (value: "For" | "Against") => void;
  team2: string;
  onTeam2Change: (t: string) => void;
  team2Perspective: "For" | "Against";
  onTeam2PerspectiveChange: (value: "For" | "Against") => void;
  statList: string[];
  stat1: string;
  onStat1Change: (s: string) => void;
  stat2: string;
  onStat2Change: (s: string) => void;
  filters?: ReactNode;
  filtersOpen?: boolean;
  onFiltersOpenChange?: (open: boolean) => void;
  summary?: (string | false)[];
}

export function TeamSelectors({
  teamList,
  team1,
  onTeam1Change,
  team1Perspective,
  onTeam1PerspectiveChange,
  team2,
  onTeam2Change,
  team2Perspective,
  onTeam2PerspectiveChange,
  statList,
  stat1,
  onStat1Change,
  stat2,
  onStat2Change,
  filters,
  filtersOpen,
  onFiltersOpenChange,
  summary = [],
}: TeamSelectorsProps) {
  return <StatsFilterBar primary={<>
    <SearchableSelect label="Team 1" value={team1} options={teamList} onChange={onTeam1Change} />
    <SearchableSelect label="Team 2" value={team2} options={["None", ...teamList]} onChange={onTeam2Change} />
    <SearchableSelect label="Stat" value={stat1} options={statList} onChange={onStat1Change} />
  </>} open={filtersOpen} onOpenChange={onFiltersOpenChange} summary={[...summary, team1Perspective === "Against" && "Team 1 against", team2Perspective === "Against" && "Team 2 against", stat2 !== "None" && `vs ${stat2}`]}>
    <SearchableSelect label="Compare with" value={stat2} options={["None", ...statList]} onChange={onStat2Change} />
    <Select label="Team 1 view" value={team1Perspective} options={["For", "Against"]} onChange={(value) => onTeam1PerspectiveChange(value as "For" | "Against")} />
    <Select label="Team 2 view" value={team2Perspective} options={["For", "Against"]} onChange={(value) => onTeam2PerspectiveChange(value as "For" | "Against")} />
    {filters ? <div className="stats-filter-wide">{filters}</div> : null}
  </StatsFilterBar>;
}
