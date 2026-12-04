/** NRL kick-off times are shown in Sydney time, labelled AEST or AEDT. */
const SYDNEY = "Australia/Sydney";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const partsFormatter = new Intl.DateTimeFormat("en-AU", {
  timeZone: SYDNEY,
  weekday: "short",
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZoneName: "short",
});

function parse(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parts(date: Date): Record<string, string> {
  return Object.fromEntries(partsFormatter.formatToParts(date).map((part) => [part.type, part.value]));
}

export function sydneyZoneLabel(value: string | Date): "AEST" | "AEDT" | null {
  const date = parse(value);
  if (!date) return null;
  // Intl reports "GMT+11"/"AEDT" depending on the runtime's locale data.
  const zone = parts(date).timeZoneName ?? "";
  return zone.includes("11") || zone === "AEDT" ? "AEDT" : "AEST";
}

/** "Thu 5 Mar, 7:50pm AEDT" */
export function formatKickoff(value: string | Date): string {
  const date = parse(value);
  if (!date) return "—";
  const p = parts(date);
  const period = (p.dayPeriod ?? "").toLowerCase().replace(/\./g, "");
  return `${p.weekday} ${Number(p.day)} ${MONTHS[Number(p.month) - 1]}, ${p.hour}:${p.minute}${period} ${sydneyZoneLabel(date)}`;
}

/** "7:50pm" in Sydney time */
export function formatKickoffTime(value: string | Date): string {
  const date = parse(value);
  if (!date) return "—";
  const p = parts(date);
  return `${p.hour}:${p.minute}${(p.dayPeriod ?? "").toLowerCase().replace(/\./g, "")}`;
}

/** Sydney calendar date as YYYY-MM-DD, for grouping fixtures by day. */
export function sydneyDateKey(value: string | Date): string | null {
  const date = parse(value);
  if (!date) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: SYDNEY, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
