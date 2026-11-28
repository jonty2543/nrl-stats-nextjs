"use client";

import { useEffect, useMemo, useState } from "react";
import { TEAM_SHARE_POSITION_GROUPS, type TeamShareMetric, type TeamShareSeries } from "@/lib/data/receipt-share";
import { buildShareLinesScale, SHARE_LINES_DESKTOP_LAYOUT, SHARE_LINES_MOBILE_LAYOUT, shareLinesGeometry, shareTeamColor } from "@/lib/charts/share-lines-layout";

interface ReceiptShareLinesProps {
  series: TeamShareSeries[];
  metric: TeamShareMetric;
  loading?: boolean;
}

const DESKTOP_LAYOUT = SHARE_LINES_DESKTOP_LAYOUT;
const MOBILE_LAYOUT = SHARE_LINES_MOBILE_LAYOUT;
const teamColor = shareTeamColor;

export function ReceiptShareLines({ series, metric, loading = false }: ReceiptShareLinesProps) {
  const [hoveredTeam, setHoveredTeam] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const chart = useMemo(() => buildShareLinesScale(series, metric), [metric, series]);

  if (series.length === 0) {
    return (
      <div className="grid min-h-96 place-items-center text-sm text-nrl-muted">
        {loading ? "Loading team shares…" : "No team share data is available for this selection."}
      </div>
    );
  }

  const { width, height, margin } = isMobile ? MOBILE_LAYOUT : DESKTOP_LAYOUT;
  const { plotWidth, plotHeight, xScale, yScale } = shareLinesGeometry({ width, height, margin }, chart.yMax);
  const hovered = series.find((team) => team.team === hoveredTeam) ?? null;

  return (
    <div>
      <div className="flex min-h-10 items-center px-2 text-xs text-nrl-muted sm:text-[10px]">
        {hovered ? (
          <div><span className="font-black text-nrl-text">{hovered.team}</span></div>
        ) : null}
      </div>

      <svg className="h-auto w-full" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Average starter ${metric.toLowerCase()} share by position for all teams`}>
        <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} rx="8" fill="var(--color-nrl-bg)" />
        {chart.ticks.map((tick) => {
          const y = yScale(tick);
          return (
            <g key={tick}>
              <line x1={margin.left} y1={y} x2={margin.left + plotWidth} y2={y} stroke="var(--color-nrl-border)" opacity="0.45" />
              <text x={margin.left - 12} y={y + (isMobile ? 7 : 4)} textAnchor="end" fill="var(--color-nrl-muted)" fontSize={isMobile ? 19 : 12}>{tick.toFixed(0)}%</text>
            </g>
          );
        })}
        {TEAM_SHARE_POSITION_GROUPS.map((group, index) => {
          const x = xScale(index);
          return (
            <g key={group}>
              <line x1={x} y1={margin.top} x2={x} y2={margin.top + plotHeight} stroke="var(--color-nrl-border)" opacity="0.25" />
              <text x={x} y={margin.top + plotHeight + (isMobile ? 38 : 28)} textAnchor="middle" fill="var(--color-nrl-text)" fontSize={isMobile ? 18 : 13} fontWeight="800">{group}</text>
            </g>
          );
        })}

        {series.map((team, teamIndex) => {
          const color = teamColor(teamIndex);
          const path = TEAM_SHARE_POSITION_GROUPS.map((group, index) => `${index === 0 ? "M" : "L"} ${xScale(index)} ${yScale(team.values[group])}`).join(" ");
          const active = hoveredTeam === team.team;
          const dimmed = hoveredTeam !== null && !active;
          return (
            <g
              key={team.team}
              tabIndex={0}
              role="button"
              aria-label={`${team.team}: ${TEAM_SHARE_POSITION_GROUPS.map((group) => `${group} ${team.values[group].toFixed(1)} percent, rank ${chart.ranks.get(`${team.team}|${group}`) ?? "-"}`).join(", ")}`}
              onMouseEnter={() => setHoveredTeam(team.team)}
              onMouseLeave={() => setHoveredTeam(null)}
              onFocus={() => setHoveredTeam(team.team)}
              onBlur={() => setHoveredTeam(null)}
              className="cursor-pointer outline-none"
              opacity={dimmed ? 0.12 : active ? 1 : 0.68}
            >
              <path d={path} fill="none" stroke={color} strokeWidth={isMobile ? active ? 5 : 2.5 : active ? 4 : 2} strokeLinejoin="round" strokeLinecap="round" />
              {TEAM_SHARE_POSITION_GROUPS.map((group, index) => {
                const x = xScale(index);
                const y = yScale(team.values[group]);
                const rankLabelY = y < margin.top + 36 ? y + (isMobile ? 34 : 26) : y - (isMobile ? 24 : 18);
                const rankBadgeWidth = isMobile ? 44 : 32;
                const rankBadgeHeight = isMobile ? 28 : 20;
                return (
                  <g key={group}>
                    <circle cx={x} cy={y} r={isMobile ? active ? 8 : 5.5 : active ? 5 : 3.5} fill={color} stroke="var(--color-nrl-bg)" strokeWidth="1.5" />
                    {active ? (
                      <g aria-hidden="true">
                        <rect x={x - rankBadgeWidth / 2} y={rankLabelY - rankBadgeHeight + (isMobile ? 6 : 4)} width={rankBadgeWidth} height={rankBadgeHeight} rx={rankBadgeHeight / 2} fill="var(--color-nrl-bg)" stroke={color} strokeWidth={isMobile ? 2 : 1.5} />
                        <text x={x} y={rankLabelY} textAnchor="middle" fill={color} fontSize={isMobile ? 18 : 13} fontWeight="900">#{chart.ranks.get(`${team.team}|${group}`)}</text>
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </g>
          );
        })}

        <text transform={`translate(${isMobile ? 24 : 20} ${margin.top + plotHeight / 2}) rotate(-90)`} textAnchor="middle" fill="var(--color-nrl-text)" fontSize="15" fontWeight="900">AVERAGE {metric.toUpperCase()} SHARE · %</text>
      </svg>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 px-2 pb-2 sm:grid-cols-3 lg:grid-cols-6">
        {series.map((team, index) => (
          <button
            key={team.team}
            type="button"
            onMouseEnter={() => setHoveredTeam(team.team)}
            onMouseLeave={() => setHoveredTeam(null)}
            onFocus={() => setHoveredTeam(team.team)}
            onBlur={() => setHoveredTeam(null)}
            className={`flex min-w-0 items-center gap-1.5 text-left text-[11px] transition-opacity sm:text-[9px] ${hoveredTeam && hoveredTeam !== team.team ? "opacity-30" : "opacity-100"}`}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: teamColor(index) }} />
            <span className="truncate text-nrl-muted">{team.team}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
