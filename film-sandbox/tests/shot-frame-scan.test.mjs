import test from "node:test";
import assert from "node:assert/strict";
import { summarizeShotFrameScan } from "../src/shot-frame-scan.js";

test("groups consecutive off-frame samples into time intervals", () => {
  const result = summarizeShotFrameScan([
    { time: 0, status: "in-frame" }, { time: 0.5, status: "off-frame" },
    { time: 1, status: "off-frame" }, { time: 1.5, status: "in-frame" },
  ], 0, 1.5);
  assert.equal(result.status, "attention");
  assert.deepEqual(result.offFrameIntervals, [{ start: 0.5, end: 1 }]);
});

test("reports edge-only intervals for partially visible vehicle samples", () => {
  const result = summarizeShotFrameScan([
    { time: 0, status: "in-frame" }, { time: 1, status: "edge" }, { time: 2, status: "in-frame" },
  ], 0, 2);
  assert.equal(result.status, "review");
  assert.deepEqual(result.edgeIntervals, [{ start: 1, end: 1 }]);
});

test("reports clear only when all samples are in frame", () => {
  assert.equal(summarizeShotFrameScan([
    { time: 0, status: "in-frame" }, { time: 1, status: "in-frame" },
  ], 0, 1).status, "clear");
});

test("returns unknown for empty or incomplete samples", () => {
  assert.equal(summarizeShotFrameScan([], 0, 2).status, "unknown");
  assert.equal(summarizeShotFrameScan([{ time: 0, status: "unknown" }], 0, 2).status, "unknown");
});

test("ignores incomplete samples outside the requested shot interval", () => {
  const result = summarizeShotFrameScan([
    { time: -1, status: "unknown" },
    { time: 0, status: "in-frame" },
    { time: 1, status: "in-frame" },
    { time: 2, status: "unknown" },
  ], 0, 1);
  assert.equal(result.status, "clear");
});
