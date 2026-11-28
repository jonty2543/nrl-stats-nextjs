import sharp from "sharp";

// Fetches remote images (player head shots, team logos) as data: URIs so the
// server-side SVG renderer can embed them. Failures resolve to null and the
// chart falls back to the same placeholder the page shows.

const MAX_IMAGE_BYTES = 1_500_000;
/** Faces are drawn at 36px; 160px keeps them sharp at 4x output sizes. */
const MAX_EDGE = 160;
const TIMEOUT_MS = 4000;
const cache = new Map<string, Promise<string | null>>();

async function fetchDataUri(url: string): Promise<string | null> {
  if (!/^https:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (!response.ok || !/^image\/(png|jpe?g|webp|gif|svg\+xml)$/i.test(type)) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return null;
    if (/svg/i.test(type)) return `data:${type};base64,${bytes.toString("base64")}`;
    // resvg can't decode WebP (most cached head shots), so normalise to a small PNG.
    const png = await sharp(bytes).resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function imageDataUri(url: string | null | undefined): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  let pending = cache.get(url);
  if (!pending) {
    pending = fetchDataUri(url);
    cache.set(url, pending);
    // Keep the per-instance cache bounded.
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
  }
  return pending;
}

export async function imageDataUris(urls: (string | null | undefined)[]): Promise<(string | null)[]> {
  return Promise.all(urls.map(imageDataUri));
}
