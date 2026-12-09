"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-fetches the betting page every minute while it is visible, so odds stay current. */
export function BettingSnapshotRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
