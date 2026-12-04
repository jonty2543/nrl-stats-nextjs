"use client";

import { useState, useTransition } from "react";
import { refreshHome } from "./refresh-action";

export function HomeRetry() {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return <span>
    <button type="button" className="site-text-button" disabled={pending} onClick={() => startTransition(async () => {
      setFailed(false);
      try { await refreshHome(); } catch { setFailed(true); }
    })}>{pending ? "Refreshing…" : "Try again"}</button>
    {failed ? <span role="status">Couldn&apos;t refresh. Please try again.</span> : null}
  </span>;
}
