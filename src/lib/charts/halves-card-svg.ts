import { readFileSync } from "node:fs";
import path from "node:path";
import type { HalvesPairingPoint, PlayerAttackComparisonStat } from "@/lib/data/player-attack";
import { HALVES_LEFT_COLOR, HALVES_RIGHT_COLOR, halvesTotalLabel } from "@/lib/plots/halves-pairing-style";
import { cardSvg, escapeXml, themes, type CardSize } from "./chart-card-svg";

// SVG version of components/charts/halves-pairing-bars.tsx. Sizes are the
// page's CSS pixel sizes (text-xs = 12, text-[9px] = 9, h-9 faces = 36, h-3
// bar = 12, py-5 = 20) so a row looks the same as on the site.

const ROW_HEIGHT = 136;
const FACE = 36;
const BAR_INSET = 20;

let silhouette: string | null = null;
function silhouetteDataUri(): string {
  silhouette ??= `data:image/svg+xml;base64,${readFileSync(path.join(process.cwd(), "public", "player-silhouette.svg")).toString("base64")}`;
  return silhouette;
}

const r = (value: number) => Math.round(value * 100) / 100;

export function renderHalvesCardSvg({
  pairings,
  faces,
  stat,
  title,
  note,
  emptyMessage,
  ...size
}: CardSize & {
  pairings: HalvesPairingPoint[];
  /** [left, right] data URIs per pairing, null = silhouette. */
  faces: [string | null, string | null][];
  stat: PlayerAttackComparisonStat;
  title: string;
  note: string;
  emptyMessage: string;
}): string {
  const colors = themes[size.theme];
  return cardSvg(size, title, note, (box) => {
    if (!pairings.length) {
      return `<text x="${r(box.designWidth / 2)}" y="${r((box.chartTop + box.chartBottom) / 2)}" text-anchor="middle" font-size="14" font-weight="900" fill="${colors.muted}">${escapeXml(emptyMessage)}</text>`;
    }
    const viewHeight = Math.max(box.chartHeight, pairings.length * ROW_HEIGHT);
    const viewWidth = box.chartWidth * viewHeight / box.chartHeight;
    const rowHeight = viewHeight / pairings.length;
    const statLabel = stat.toLowerCase();
    const parts = [`<svg x="${box.chartLeft}" y="${r(box.chartTop)}" width="${r(box.chartWidth)}" height="${r(box.chartHeight)}" viewBox="0 0 ${r(viewWidth)} ${r(viewHeight)}">`];
    parts.push(`<defs><clipPath id="face" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>`);

    pairings.forEach((pairing, index) => {
      const top = index * rowHeight + (rowHeight - ROW_HEIGHT) / 2;
      if (index > 0) parts.push(`<line x1="0" x2="${r(viewWidth)}" y1="${r(index * rowHeight)}" y2="${r(index * rowHeight)}" stroke="${colors.line}"/>`);
      const nameY = top + 20 + 12;
      const shareY = nameY + 16;
      // Names, shares and the centre team/games label.
      parts.push(`<text x="0" y="${r(nameY)}" font-size="12" font-weight="900" fill="${colors.foreground}">${escapeXml(pairing.leftPlayer)}</text>`);
      parts.push(`<text x="0" y="${r(shareY)}" font-size="12" font-weight="700" fill="${HALVES_LEFT_COLOR}">${pairing.leftShare.toFixed(1)}%</text>`);
      parts.push(`<text x="${r(viewWidth)}" y="${r(nameY)}" text-anchor="end" font-size="12" font-weight="900" fill="${colors.foreground}">${escapeXml(pairing.rightPlayer)}</text>`);
      parts.push(`<text x="${r(viewWidth)}" y="${r(shareY)}" text-anchor="end" font-size="12" font-weight="700" fill="${HALVES_RIGHT_COLOR}">${pairing.rightShare.toFixed(1)}%</text>`);
      parts.push(`<text x="${r(viewWidth / 2)}" y="${r(shareY - 12)}" text-anchor="middle" font-size="9" font-weight="700" letter-spacing="0.4" fill="${colors.muted}">${escapeXml(pairing.team.toUpperCase())}</text>`);
      parts.push(`<text x="${r(viewWidth / 2)}" y="${r(shareY)}" text-anchor="middle" font-size="9" font-weight="700" letter-spacing="0.4" fill="${colors.muted}">${pairing.games} GAMES</text>`);

      // Split bar.
      const barTop = shareY + 4 + 20;
      const barLeft = BAR_INSET;
      const barWidth = viewWidth - BAR_INSET * 2;
      const split = barLeft + barWidth * pairing.leftShare / 100;
      parts.push(`<clipPath id="bar${index}"><rect x="${barLeft}" y="${r(barTop)}" width="${r(barWidth)}" height="12" rx="6"/></clipPath>`);
      parts.push(`<g clip-path="url(#bar${index})"><rect x="${barLeft}" y="${r(barTop)}" width="${r(split - barLeft)}" height="12" fill="${HALVES_LEFT_COLOR}"/><rect x="${r(split)}" y="${r(barTop)}" width="${r(barLeft + barWidth - split)}" height="12" fill="${HALVES_RIGHT_COLOR}"/></g>`);

      // Faces: two overlapping 36px circles centred on the split, clamped 40px from each end.
      const centre = Math.min(Math.max(split, barLeft + 40), barLeft + barWidth - 40);
      const faceTop = barTop + 6 - FACE / 2;
      const [leftFace, rightFace] = faces[index] ?? [null, null];
      ([[leftFace, centre - FACE + 4, HALVES_LEFT_COLOR], [rightFace, centre - 4, HALVES_RIGHT_COLOR]] as const).forEach(([face, x, color]) => {
        parts.push(`<circle cx="${r(x + FACE / 2)}" cy="${r(faceTop + FACE / 2)}" r="${FACE / 2}" fill="${colors.background}"/>`);
        parts.push(`<image href="${face ?? silhouetteDataUri()}" x="${r(x + 2)}" y="${r(faceTop + 2)}" width="${FACE - 4}" height="${FACE - 4}" preserveAspectRatio="xMidYMin slice" clip-path="url(#face)"/>`);
        parts.push(`<circle cx="${r(x + FACE / 2)}" cy="${r(faceTop + FACE / 2)}" r="${FACE / 2 - 1}" fill="none" stroke="${color}" stroke-width="2"/>`);
      });

      // Totals.
      const totalsY = barTop + 12 + 16 + 9;
      parts.push(`<text x="${BAR_INSET}" y="${r(totalsY)}" font-size="9" font-weight="700" fill="${colors.muted}">${escapeXml(`${halvesTotalLabel(pairing.leftValue)} ${statLabel}`)}</text>`);
      parts.push(`<text x="${r(viewWidth - BAR_INSET)}" y="${r(totalsY)}" text-anchor="end" font-size="9" font-weight="700" fill="${colors.muted}">${escapeXml(`${halvesTotalLabel(pairing.rightValue)} ${statLabel}`)}</text>`);
    });
    parts.push("</svg>");
    return parts.join("");
  });
}
