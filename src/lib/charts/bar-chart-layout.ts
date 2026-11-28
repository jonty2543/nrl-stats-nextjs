/**
 * Pure bar-chart geometry, shared by the on-site Round by Round chart (React)
 * and the `/api/chart` PNG renderer so bars, gridlines, axis ticks and labels
 * are identical in both places.
 */

/** Opacity used for unselected bars on the site. */
export const BAR_OPACITY = 0.78;
export const TICK_RATIOS = [0, 0.25, 0.5, 0.75, 1] as const;

export interface BarSlot {
  key: string | number;
  /** Axis label under the slot, e.g. "R12" or "6 Mar". */
  label: string;
  /** null = no game in this slot (rendered as an em dash). */
  value: number | null;
  /** Tooltip / accessible description. */
  title?: string;
}

export interface BarChartFrame {
  width: number;
  height: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Max bar width in px; the site uses 16. */
  maxBarWidth?: number;
  /** Bar width as a fraction of the slot width; the site uses 0.5. */
  barWidthRatio?: number;
  /** Minimum drawn bar height so zero values stay visible. */
  minBarHeight?: number;
}

export interface BarChartLayout {
  min: number;
  max: number;
  /** y pixel of the zero baseline. */
  zeroY: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  step: number;
  ticks: { value: number; y: number; label: string }[];
  bars: (BarSlot & { cx: number; x: number; y: number; barWidth: number; barHeight: number })[];
}

export function buildBarChartLayout(slots: BarSlot[], frame: BarChartFrame): BarChartLayout {
  const values = slots.flatMap((slot) => slot.value === null ? [] : [slot.value]);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const plotTop = frame.top;
  const plotBottom = frame.height - frame.bottom;
  const plotLeft = frame.left;
  const plotRight = frame.width - frame.right;
  const step = (plotRight - plotLeft) / Math.max(slots.length, 1);
  const y = (value: number) => plotBottom - (value - min) / (max - min) * (plotBottom - plotTop);
  const barWidth = Math.min(frame.maxBarWidth ?? 16, step * (frame.barWidthRatio ?? 0.5));
  const minBarHeight = frame.minBarHeight ?? 2;
  const zeroY = y(0);

  return {
    min,
    max,
    zeroY,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    step,
    ticks: TICK_RATIOS.map((ratio) => {
      const value = min + (max - min) * ratio;
      return { value, y: y(value), label: value.toFixed(max < 10 ? 1 : 0) };
    }),
    bars: slots.map((slot, index) => {
      const cx = plotLeft + (index + 0.5) * step;
      const valueY = slot.value === null ? zeroY : y(slot.value);
      return {
        ...slot,
        cx,
        x: cx - barWidth / 2,
        y: Math.min(valueY, zeroY),
        barWidth,
        barHeight: Math.max(Math.abs(valueY - zeroY), minBarHeight),
      };
    }),
  };
}
