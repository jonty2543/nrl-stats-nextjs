import { cardSvg, escapeXml, fitViewBox, themes, type CardSize } from "./chart-card-svg";
import { HEATMAP_SUMMARY_ROWS, heatmapCellColor, heatmapCellRatio, isRabbitohs, type HeatmapTable } from "./heatmap-layout";

// SVG version of the table in components/charts/matchup-heatmap.tsx, at the
// page's sizes: 11px text, 6px cell spacing, 28px logos, rounded cells.

const SPACING = 6;
const ROW = 28;
const HEADER = 30;
const TEAM_COL = 56;
const MIN_CELL = 70;

const r = (value: number) => Math.round(value * 100) / 100;

export function renderHeatmapCardSvg({
  table,
  logos,
  title,
  note,
  emptyMessage,
  ...size
}: CardSize & {
  table: HeatmapTable;
  /** Team name → logo data URI. */
  logos: Map<string, string | null>;
  title: string;
  note: string;
  emptyMessage: string;
}): string {
  const colors = themes[size.theme];
  return cardSvg(size, title, note, (box) => {
    const { positions, sortedTeams, columnRanges, higherIsGood, summaryCells, decimals, valueSuffix } = table;
    if (!sortedTeams.length) {
      return `<text x="${r(box.designWidth / 2)}" y="${r((box.chartTop + box.chartBottom) / 2)}" text-anchor="middle" font-size="14" fill="${colors.muted}">${escapeXml(emptyMessage)}</text>`;
    }
    const rowCount = sortedTeams.length + HEATMAP_SUMMARY_ROWS.length;
    const minWidth = TEAM_COL + positions.length * (MIN_CELL + SPACING) + SPACING;
    const minHeight = HEADER + rowCount * (ROW + SPACING) + SPACING;
    const view = fitViewBox(box, minWidth, minHeight);
    const cellWidth = (view.width - TEAM_COL - SPACING * (positions.length + 1)) / positions.length;
    const rowStep = ROW + SPACING;
    // Centre the table vertically when the box is taller than it needs.
    const top = (view.height - minHeight) / 2;
    const colX = (index: number) => TEAM_COL + SPACING + index * (cellWidth + SPACING);
    const rowY = (index: number) => top + HEADER + SPACING + index * rowStep;
    const parts = [
      `<svg x="${box.chartLeft}" y="${r(box.chartTop)}" width="${r(box.chartWidth)}" height="${r(box.chartHeight)}" viewBox="0 0 ${r(view.width)} ${r(view.height)}">`,
      `<defs><filter id="rabbitohs" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="1" result="grown"/><feFlood flood-color="#fff"/><feComposite in2="grown" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`,
    ];

    parts.push(`<text x="${TEAM_COL / 2}" y="${r(top + HEADER / 2 + 4)}" text-anchor="middle" font-size="11" font-weight="700" fill="${colors.foreground}">Team</text>`);
    positions.forEach((position, index) => {
      const sorted = index === table.sortIndex;
      parts.push(`<text x="${r(colX(index) + cellWidth / 2)}" y="${r(top + HEADER / 2 + 4)}" text-anchor="middle" font-size="11" font-weight="700" fill="${sorted ? colors.accent : colors.foreground}">${escapeXml(position)}</text>`);
    });

    sortedTeams.forEach((team, rowIndex) => {
      const y = rowY(rowIndex);
      const logo = logos.get(team.team);
      if (logo) {
        parts.push(`<image href="${logo}" x="${(TEAM_COL - 28) / 2}" y="${r(y)}" width="28" height="28" preserveAspectRatio="xMidYMid meet"${isRabbitohs(team.team) ? ' filter="url(#rabbitohs)"' : ""}/>`);
      } else {
        parts.push(`<text x="${TEAM_COL / 2}" y="${r(y + ROW / 2 + 4)}" text-anchor="middle" font-size="11" fill="${colors.muted}">${escapeXml(team.team.slice(0, 3).toUpperCase())}</text>`);
      }
      team.cells.forEach((cell, index) => {
        const x = colX(index);
        const ratio = heatmapCellRatio(cell.value, columnRanges[index], higherIsGood);
        if (ratio !== null) parts.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(cellWidth)}" height="${ROW}" rx="4" fill="${heatmapCellColor(ratio, colors.background)}"/>`);
        const label = cell.value == null ? "—" : `${cell.value.toFixed(decimals)}${valueSuffix}`;
        parts.push(`<text x="${r(x + cellWidth / 2)}" y="${r(y + ROW / 2 + 4)}" text-anchor="middle" font-size="11" font-weight="700" fill="${ratio === null ? colors.muted : colors.page}">${escapeXml(label)}</text>`);
      });
    });

    HEATMAP_SUMMARY_ROWS.forEach((row, offset) => {
      const y = rowY(sortedTeams.length + offset);
      parts.push(`<text x="${TEAM_COL / 2}" y="${r(y + ROW / 2 + 4)}" text-anchor="middle" font-size="11" font-weight="900" fill="${colors.accent}">${row.label}</text>`);
      summaryCells.forEach((cell, index) => {
        const x = colX(index);
        const value = cell[row.key];
        parts.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(cellWidth)}" height="${ROW}" rx="4" fill="${colors.panel2}"/>`);
        parts.push(`<text x="${r(x + cellWidth / 2)}" y="${r(y + ROW / 2 + 4)}" text-anchor="middle" font-size="11" font-weight="900" fill="${colors.accent}">${value == null ? "—" : `${value.toFixed(decimals)}${valueSuffix}`}</text>`);
      });
    });

    parts.push("</svg>");
    return parts.join("");
  });
}
