import { timingSafeEqual } from "node:crypto";

export function authorizeBettingRefresh(request: Request, secret: string | undefined): boolean {
  if (!secret?.trim()) return false;
  const expected = Buffer.from(`Bearer ${secret.trim()}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
