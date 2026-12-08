/** Halves contribution split colours, shared by the page and the PNG renderer. */
export const HALVES_LEFT_COLOR = "#a78bfa";
export const HALVES_RIGHT_COLOR = "#10f08b";
export const HALVES_SORT_OPTIONS = ["Ascending · most different", "Descending · closest to 50/50"] as const;

export function halvesTotalLabel(value: number): string {
  return Math.round(value).toLocaleString("en-AU");
}
