"use client";

import { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Navigate through the server loader so history restores both filters and data. */
export function useStatsNavigation() {
  const router = useRouter();
  const params = useSearchParams();
  return useCallback((changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.push(`/stats?${next}`, { scroll: false });
  }, [params, router]);
}
