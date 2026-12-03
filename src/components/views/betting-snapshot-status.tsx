"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { bettingSnapshotIsStale } from "@/lib/betting/prepared-snapshot";

export function BettingSnapshotStatus({ preparedAt, sourceAt }: { preparedAt: string; sourceAt: string }) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(tick, 60_000);
    const initial = setTimeout(() => setNow(Date.now()), 0);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [router]);
  const stale = bettingSnapshotIsStale(preparedAt, sourceAt, now ?? Date.parse(preparedAt));
  const sourceTime = Number.isFinite(Date.parse(sourceAt))
    ? new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", dateStyle: "short", timeStyle: "short" }).format(new Date(sourceAt))
    : "unknown";
  return (
    <div role="status" className={`mb-4 border px-3 py-2 text-xs ${stale ? "border-amber-400/50 text-amber-200" : "border-nrl-border text-nrl-muted"}`}>
      Odds updated: {sourceTime} AEST · Snapshot refreshed {now === null ? "recently" : `${Math.max(0, Math.floor((now - Date.parse(preparedAt)) / 60_000))} min ago`}.
      {stale ? " Data may be outdated—verify current prices with the bookmaker." : " Automatic refresh every 15 minutes."}
    </div>
  );
}
