import assert from "node:assert/strict";
import test from "node:test";
import { cachedLargeData, decodeLargeData, encodeLargeData, splitParts } from "./large-data-cache";

test("large datasets round-trip through gzip parts", () => {
  const rows = Array.from({ length: 5000 }, (_, index) => ({ Name: `Player ${index}`, Year: "2026", Value: Math.random() }));
  const { id, data } = encodeLargeData(rows);
  const parts = splitParts(data, 4096);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(""), data);
  assert.deepEqual(decodeLargeData(parts.join("")), rows);
  assert.equal(encodeLargeData(rows).id, id);
});

test("an empty dataset is one empty part", () => {
  assert.deepEqual(splitParts(""), [""]);
});

test("repeat reads share one load outside production", async () => {
  let loads = 0;
  const load = async () => { loads += 1; return [1, 2, 3]; };
  const [first, second] = await Promise.all([
    cachedLargeData(["test", "shared"], load, { revalidate: 60 }),
    cachedLargeData(["test", "shared"], load, { revalidate: 60 }),
  ]);
  assert.deepEqual(first, [1, 2, 3]);
  assert.deepEqual(second, [1, 2, 3]);
  assert.equal(loads, 1);
});
