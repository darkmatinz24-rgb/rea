import test from "node:test";
import assert from "node:assert/strict";
import { getSceneTimeDelta } from "../src/scene-clock.js";

test("paused timeline produces no scene or physics time", () => {
  assert.equal(getSceneTimeDelta(1 / 30, false, 1), 0);
  assert.equal(getSceneTimeDelta(0.1, false, 2), 0);
});

test("normal playback advances by render elapsed time", () => {
  assert.equal(getSceneTimeDelta(1 / 60, true, 1), 1 / 60);
});

test("slow motion and speed ramps share one multiplicative scene scale", () => {
  const expectedDeltas = [0.02, 0.05, 0.01, 0.2];
  const scales = [0.2, 0.5, 0.1, 2];

  for (let index = 0; index < scales.length; index += 1) {
    const actual = getSceneTimeDelta(0.1, true, scales[index]);
    assert.ok(
      Math.abs(actual - expectedDeltas[index]) < 1e-12,
      `expected scene delta ${expectedDeltas[index]}, received ${actual}`,
    );
  }
});

test("rejects invalid elapsed time and scale", () => {
  for (const value of [-1, Infinity, NaN])
    assert.throws(() => getSceneTimeDelta(value, true, 1), RangeError);
  for (const value of [-1, Infinity, NaN])
    assert.throws(() => getSceneTimeDelta(0.1, true, value), RangeError);
});
