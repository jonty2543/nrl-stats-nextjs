"use client";

import { useEffect, useId, useRef, useState } from "react";
import "./season-select.css";

/** Keep the menu open while choosing seasons; apply the selection on close. */
export function SeasonSelect({ value, options, onChange }: {
  value: string[];
  options: string[];
  onChange: (years: string[]) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const selected = open ? draft : value;

  function close(apply: boolean) {
    if (apply) {
      const next = options.filter((year) => draft.includes(year));
      if (next.length && next.join(",") !== value.join(",")) onChange(next);
    }
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) {
        const next = options.filter((year) => draft.includes(year));
        if (next.length && next.join(",") !== value.join(",")) onChange(next);
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, draft, value, options, onChange]);

  return <div ref={root} className="season-select" onBlur={(event) => {
    if (open && !event.currentTarget.contains(event.relatedTarget)) close(true);
  }} onKeyDown={(event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close(false);
      trigger.current?.focus();
    }
  }}>
    <label id={`${id}-label`} htmlFor={`${id}-button`}>Seasons</label>
    <button ref={trigger} id={`${id}-button`} type="button" aria-expanded={open} aria-controls={`${id}-options`} onClick={() => {
      if (open) close(true);
      else { setDraft(value); setOpen(true); }
    }}>
      <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      <span>{options.length > 1 && selected.length === options.length ? "All seasons" : selected.join(", ") || "Select seasons"}</span>
    </button>
    {open ? <div id={`${id}-options`} className="season-select-options" role="group" aria-labelledby={`${id}-label`}>
      {options.length > 1 ? <label className="season-select-all">
        <input type="checkbox" checked={draft.length === options.length} onChange={(event) => {
          setDraft(event.target.checked ? options : options.slice(0, 1));
        }} />
        <span>All</span>
      </label> : null}
      {options.map((year) => <label key={year}>
        <input type="checkbox" checked={draft.includes(year)} disabled={draft.length === 1 && draft.includes(year)} onChange={(event) => {
          setDraft((current) => event.target.checked ? options.filter((option) => option === year || current.includes(option)) : current.filter((option) => option !== year));
        }} />
        <span>{year}</span>
      </label>)}
    </div> : null}
  </div>;
}
