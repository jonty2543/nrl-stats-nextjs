"use client";

import { useId, useState, type ReactNode } from "react";
import "./stats-filter-bar.css";

/** Main choices stay visible; sample and comparison settings share one panel. */
export function StatsFilterBar({ primary, children, summary = [], onReset, open, onOpenChange }: {
  primary: ReactNode;
  children?: ReactNode;
  summary?: (string | false | null | undefined)[];
  onReset?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const id = useId();
  const [localOpen, setLocalOpen] = useState(false);
  const expanded = open ?? localOpen;
  const applied = summary.filter(Boolean).join(" · ");
  return <section className="stats-filter-bar" aria-label="Filters">
    <div className="stats-filter-primary">{primary}</div>
    <div className="stats-filter-status">
      {children ? <button type="button" className="stats-filter-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => { setLocalOpen(!expanded); onOpenChange?.(!expanded); }}>
        {expanded ? "Fewer options" : "More options"}
        <span aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
      </button> : null}
      <span className="stats-filter-applied" aria-live="polite">{applied}</span>
      {onReset ? <button type="button" className="stats-filter-reset" onClick={onReset}>Reset</button> : null}
    </div>
    {children ? <div id={id} className="stats-filter-extra" hidden={!expanded}>{children}</div> : null}
  </section>;
}
