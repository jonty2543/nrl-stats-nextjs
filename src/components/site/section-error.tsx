"use client";

import { DataState } from "./ui";

export function SectionError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <DataState onRetry={reset}>This view couldn&apos;t load. Please try again.</DataState>;
}
