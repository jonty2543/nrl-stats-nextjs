"use client";

import { useEffect, useState } from "react";

// URLs this tab has already downloaded (or given up on), shared by every chart so
// switching metrics or positions never makes headshots fade in again.
const settledImageUrls = new Set<string>();
const failedImageUrls = new Set<string>();

const REVEAL_TIMEOUT_MS = 1500;

/**
 * Preloads a batch of images and reports when they should be shown, so a chart's
 * headshots appear together instead of popping in one by one. The batch is
 * released once every image has settled or after a short timeout, whichever is first.
 */
export function useImageBatch(urls: readonly string[]): { ready: boolean; failed: ReadonlySet<string> } {
  const key = urls.join("\n");
  const [state, setState] = useState({ key: "", ready: false, failedCount: 0 });
  const allSettled = urls.every((url) => settledImageUrls.has(url));

  useEffect(() => {
    const pending = key ? key.split("\n").filter((url) => !settledImageUrls.has(url)) : [];
    if (!pending.length) return;
    let cancelled = false;
    let remaining = pending.length;
    const release = () => {
      if (!cancelled) setState({ key, ready: true, failedCount: failedImageUrls.size });
    };
    const timer = window.setTimeout(release, REVEAL_TIMEOUT_MS);
    const images = pending.map((url) => {
      const image = new Image();
      image.decoding = "async";
      const settle = (failed: boolean) => {
        settledImageUrls.add(url);
        if (failed) failedImageUrls.add(url);
        remaining -= 1;
        if (remaining === 0) {
          window.clearTimeout(timer);
          release();
        }
      };
      image.onload = () => settle(false);
      image.onerror = () => settle(true);
      image.src = url;
      return image;
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const image of images) {
        image.onload = null;
        image.onerror = null;
      }
    };
  }, [key]);

  return { ready: allSettled || (state.key === key && state.ready), failed: failedImageUrls };
}
