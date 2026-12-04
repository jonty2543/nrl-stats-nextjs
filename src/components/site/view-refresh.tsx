"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function ViewRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="site-text-button" disabled={pending} onClick={() => startTransition(() => router.refresh())}>{pending ? "Refreshing…" : "Try again"}</button>;
}
