import test from "node:test";
import assert from "node:assert/strict";
import { getPhysicsReplayStepCount, PHYSICS_REPLAY_STEP, MAX_PHYSICS_REPLAY_STEPS } from "../src/physics-replay.js";

test("maps scene time to whole fixed steps and preserves fractional remainder", () => {
  assert.equal(getPhysicsReplayStepCount(0), 0);
  assert.equal(getPhysicsReplayStepCount(PHYSICS_REPLAY_STEP), 1);
  assert.equal(getPhysicsReplayStepCount(1), 60);
  assert.equal(getPhysicsReplayStepCount(1 + PHYSICS_REPLAY_STEP / 2), 60);
});

test("supports explicit fixed-step configurations", () => {
  assert.equal(getPhysicsReplayStepCount(2, 0.1, 30), 20);
});

test("rejects invalid times, steps, limits and excessive replay ranges", () => {
  for (const value of [-1, Infinity, NaN]) assert.throws(() => getPhysicsReplayStepCount(value), RangeError);
  assert.throws(() => getPhysicsReplayStepCount(1, 0), RangeError);
  assert.throws(() => getPhysicsReplayStepCount(1, 1 / 60, -1), RangeError);
  assert.throws(() => getPhysicsReplayStepCount((MAX_PHYSICS_REPLAY_STEPS + 1) / 60), RangeError);
});
