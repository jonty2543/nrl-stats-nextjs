"use client";

import { useEffect, useRef, useState } from "react";

import { useStatsNavigation } from "@/components/site/use-stats-navigation";

export function ArchetypesFrame({ cupAccessToken, season, competition, period }: { cupAccessToken: string | null; season: string | null; competition: string; period: string | null }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const navigateStats = useStatsNavigation();
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || event.data?.type !== "archetypes-filters") return;
      if (event.data.competition !== "nrl" && event.data.competition !== "cup") return;
      if (event.data.season !== null && !/^(?:19|20)\d{2}(?:,(?:19|20)\d{2})*$/.test(event.data.season)) return;
      if (typeof event.data.period !== "string" || !/^(?:all|(?:19|20)\d{2}s)$/i.test(event.data.period)) return;
      navigateStats({ competition: event.data.competition, season: event.data.season, period: event.data.period });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [navigateStats]);
  const query = new URLSearchParams({ competition });
  if (period && /^(?:all|(?:19|20)\d{2}s)$/i.test(period)) query.set("period", period);
  if (season) query.set("season", season);
  if (cupAccessToken) query.set("cupAccess", cupAccessToken);
  const [isReady, setIsReady] = useState(false);

  return (
    <section
      aria-busy={!isReady}
      className="relative min-h-0 bg-[#0b1a3f]"
    >
      {!isReady ? (
        <div role="status" aria-label="Loading archetypes" className="absolute inset-0 flex items-center justify-center">
          <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-[3px] border-emerald-400/20 border-t-emerald-400" />
        </div>
      ) : null}
      <iframe
        ref={frame}
        src={`/api/archetypes/index.html?${query}`}
        title="NRL player archetypes"
        onLoad={() => window.requestAnimationFrame(() => setIsReady(true))}
        className="block h-[calc(100vh-14.5rem)] min-h-[720px] w-full border-0 transition-opacity duration-150"
        style={{
          colorScheme: "dark",
          backgroundColor: "#0b1a3f",
          opacity: isReady ? 1 : 0,
        }}
      />
    </section>
  );
}
