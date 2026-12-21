import test from "node:test";
import assert from "node:assert/strict";
import { assessCameraShot } from "../src/shot-quality-assessment.js";

const marker = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  lensMm: 35,
};
const route = { points: [{ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: -30 }] };

test("reports shot duration and derives lens FOV using the runtime's 18mm half-sensor convention", () => {
  const result = assessCameraShot({ shot: { start: 2, end: 7 }, marker, route });
  assert.equal(result.duration, 5);
  assert.equal(result.focalLengthMm, 35);
  assert.ok(result.fovDegrees > 54 && result.fovDegrees < 55);
});

test("recognizes a marker facing along the route", () => {
  const result = assessCameraShot({ shot: { start: 0, end: 4 }, marker, route });
  assert.equal(result.coverage, "toward-route");
  assert.equal(result.status, "review");
});

test("flags a marker facing away from the nearest route point", () => {
  const away = { ...marker, rotation: { x: 0, y: 1, z: 0, w: 0 } };
  const result = assessCameraShot({ shot: { start: 0, end: 3 }, marker: away, route });
  assert.equal(result.coverage, "away-from-route");
  assert.equal(result.status, "attention");
});

test("does not invent a framing result when marker or route data is absent", () => {
  assert.equal(assessCameraShot({ shot: { start: 0, end: 2 } }).coverage, "unknown");
  assert.equal(assessCameraShot({ shot: { start: 0, end: 2 }, marker }).coverage, "unknown");
});

import test from "node:test";
import assert from "node:assert/strict";
import { assessProjectedFrame } from "../src/shot-quality-assessment.js";

function cube(x0, x1, y0, y1, z = 0) {
  return Array.from({ length: 8 }, (_, index) => ({
    x: index & 1 ? x1 : x0,
    y: index & 2 ? y1 : y0,
    z: z + (index & 4 ? 0.1 : 0),
  }));
}

test("recognizes vehicle bounds fully inside the frame", () => {
  assert.equal(assessProjectedFrame(cube(-0.4, 0.4, -0.3, 0.3)).status, "in-frame");
});

test("flags vehicle bounds beyond the frame edge", () => {
  assert.equal(assessProjectedFrame(cube(1.2, 1.8, -0.2, 0.2)).status, "off-frame");
});

test("flags partial vehicle visibility at the frame edge", () => {
  assert.equal(assessProjectedFrame(cube(0.7, 1.3, -0.2, 0.2)).status, "edge");
});

test("reports unknown for incomplete projected bounds", () => {
  assert.equal(assessProjectedFrame([]).status, "unknown");
});
