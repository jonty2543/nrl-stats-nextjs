"use client";

import { useState } from "react";
import type { PlayerStat } from "@/lib/data/types";
import { computeRecentForm } from "@/lib/data/transform";
import { FantasyGameLogTrendBrush } from "@/components/charts/fantasy-game-log-trend-brush";
import { RecentForm } from "@/components/summary/recent-form";
import { Panel, PanelHeading } from "@/components/site/ui";

const METRICS = ["Fantasy", "All Run Metres", "Tackles Made", "Tackle Breaks"];

export function PlayerProfileForm({ rows, playerName }: { rows: PlayerStat[]; playerName: string }) {
  const [metric, setMetric] = useState("Fantasy");
  // Missing results are omitted rather than plotted as zero.
  const trendRows = rows.filter((row) => typeof row[metric] === "number" && Number.isFinite(row[metric]));
  const form = computeRecentForm(playerName, rows, METRICS.filter((stat) => rows.some((row) => typeof row[stat] === "number" && Number.isFinite(row[stat]))));
  return <div className="space-y-6">
    <RecentForm results={form} single />
    <Panel labelledBy="player-trend-title">
      <PanelHeading id="player-trend-title" title="Game trends">
        <label className="site-filter-label">Statistic
          <select value={metric} onChange={(event) => setMetric(event.target.value)}>{METRICS.map((stat) => <option key={stat}>{stat}</option>)}</select>
        </label>
      </PanelHeading>
      <div className="p-4">
        <FantasyGameLogTrendBrush rows={trendRows} defaultStartYear={rows[0]?.Year} headerTitle={`${metric} by game`} valueLabel={metric} primarySeriesLabel={metric} valueAccessor={(row) => Number(row[metric])} showInternalControls />
      </div>
    </Panel>
  </div>;
}
