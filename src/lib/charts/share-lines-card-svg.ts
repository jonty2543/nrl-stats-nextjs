import { TEAM_SHARE_POSITION_GROUPS, type TeamShareMetric, type TeamShareSeries } from "@/lib/data/receipt-share";
import { cardSvg, escapeXml, fitViewBox, themes, type CardSize } from "./chart-card-svg";
import { buildShareLinesScale, SHARE_LINES_DESKTOP_LAYOUT, shareLinesGeometry, shareTeamColor } from "./share-lines-layout";

// SVG version of components/charts/receipt-share-lines.tsx (desktop layout),
// with the team legend underneath. `highlight` draws a team the way the page
// draws a hovered team: full strength with rank badges, the rest dimmed.

const LEGEND_ROW = 18;
const LEGEND_COLUMNS = 6;
const r = (value: number) => Math.round(value * 100) / 100;

export function renderShareLinesCardSvg({
  series,
  metric,
  highlight,
  title,
  note,
  ...size
}: CardSize & { series: TeamShareSeries[]; metric: TeamShareMetric; highlight: string | null; title: string; note: string }): string {
  const colors = themes[size.theme];
  return cardSvg(size, title, note, (box) => {
    if (!series.length) {
      return `<text x="${r(box.designWidth / 2)}" y="${r((box.chartTop + box.chartBottom) / 2)}" text-anchor="middle" font-size="14" fill="${colors.muted}">No team share data is available for this selection.</text>`;
    }
    const legendHeight = Math.ceil(series.length / LEGEND_COLUMNS) * LEGEND_ROW + 8;
    const base = SHARE_LINES_DESKTOP_LAYOUT;
    const view = fitViewBox(box, base.width, base.height + legendHeight);
    const chartHeight = view.height - legendHeight;
    const layout = { width: view.width, height: chartHeight, margin: base.margin };
    const scale = buildShareLinesScale(series, metric);
    const { plotWidth, plotHeight, xScale, yScale } = shareLinesGeometry(layout, scale.yMax);
    const { margin } = layout;
    const parts = [`<svg x="${box.chartLeft}" y="${r(box.chartTop)}" width="${r(box.chartWidth)}" height="${r(box.chartHeight)}" viewBox="0 0 ${r(view.width)} ${r(view.height)}">`];
    parts.push(`<rect x="${margin.left}" y="${margin.top}" width="${r(plotWidth)}" height="${r(plotHeight)}" rx="8" fill="${colors.page}"/>`);
    for (const tick of scale.ticks) {
      const y = yScale(tick);
      parts.push(`<line x1="${margin.left}" y1="${r(y)}" x2="${r(margin.left + plotWidth)}" y2="${r(y)}" stroke="${colors.line}" opacity="0.45"/>`);
      parts.push(`<text x="${margin.left - 12}" y="${r(y + 4)}" text-anchor="end" fill="${colors.muted}" font-size="12">${tick.toFixed(0)}%</text>`);
    }
    TEAM_SHARE_POSITION_GROUPS.forEach((group, index) => {
      const x = xScale(index);
      parts.push(`<line x1="${r(x)}" y1="${margin.top}" x2="${r(x)}" y2="${r(margin.top + plotHeight)}" stroke="${colors.line}" opacity="0.25"/>`);
      parts.push(`<text x="${r(x)}" y="${r(margin.top + plotHeight + 28)}" text-anchor="middle" fill="${colors.foreground}" font-size="13" font-weight="800">${group}</text>`);
    });

    const drawTeam = (team: TeamShareSeries, teamIndex: number) => {
      const color = shareTeamColor(teamIndex);
      const active = highlight === team.team;
      const dimmed = highlight !== null && !active;
      const path = TEAM_SHARE_POSITION_GROUPS.map((group, index) => `${index === 0 ? "M" : "L"} ${r(xScale(index))} ${r(yScale(team.values[group]))}`).join(" ");
      parts.push(`<g opacity="${dimmed ? 0.12 : active ? 1 : 0.68}">`);
      parts.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="${active ? 4 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
      TEAM_SHARE_POSITION_GROUPS.forEach((group, index) => {
        const x = xScale(index);
        const y = yScale(team.values[group]);
        parts.push(`<circle cx="${r(x)}" cy="${r(y)}" r="${active ? 5 : 3.5}" fill="${color}" stroke="${colors.page}" stroke-width="1.5"/>`);
        if (active) {
          const labelY = y < margin.top + 36 ? y + 26 : y - 18;
          parts.push(`<rect x="${r(x - 16)}" y="${r(labelY - 16)}" width="32" height="20" rx="10" fill="${colors.page}" stroke="${color}" stroke-width="1.5"/>`);
          parts.push(`<text x="${r(x)}" y="${r(labelY)}" text-anchor="middle" fill="${color}" font-size="13" font-weight="900">#${scale.ranks.get(`${team.team}|${group}`)}</text>`);
        }
      });
      parts.push("</g>");
    };
    // Highlighted team last so it sits on top.
    series.forEach((team, index) => { if (team.team !== highlight) drawTeam(team, index); });
    series.forEach((team, index) => { if (team.team === highlight) drawTeam(team, index); });

    parts.push(`<text transform="translate(20 ${r(margin.top + plotHeight / 2)}) rotate(-90)" text-anchor="middle" fill="${colors.foreground}" font-size="15" font-weight="900">AVERAGE ${escapeXml(metric.toUpperCase())} SHARE · %</text>`);

    const columnWidth = (view.width - 16) / LEGEND_COLUMNS;
    series.forEach((team, index) => {
      const x = 8 + (index % LEGEND_COLUMNS) * columnWidth;
      const y = chartHeight + 8 + Math.floor(index / LEGEND_COLUMNS) * LEGEND_ROW;
      const faded = highlight !== null && highlight !== team.team;
      parts.push(`<g opacity="${faded ? 0.3 : 1}"><circle cx="${r(x + 5)}" cy="${r(y + 5)}" r="5" fill="${shareTeamColor(index)}"/><text x="${r(x + 16)}" y="${r(y + 9)}" font-size="11" fill="${colors.muted}">${escapeXml(team.team)}</text></g>`);
    });
    parts.push("</svg>");
    return parts.join("");
  });
}
