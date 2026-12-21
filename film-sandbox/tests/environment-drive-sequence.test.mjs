import test from "node:test";
import assert from "node:assert/strict";
import { buildEnvironmentDriveSequence } from "../src/environment-drive-sequence.js";

const scene = {
  name: "Highway take",
  duration: 40,
  actors: [{ id: "director" }],
  events: [{ time: 2, end: 3, type: "cameraShake" }],
  cameraShots: [{ start: 0, end: 40, preset: "wide" }],
};
const route = { id: "mountain-road", points: [{x:0,y:0,z:0},{x:0,y:0,z:100}] };
const markers = [{ id: "opening" }, { id: "tracking" }, { id: "closing" }];

test("builds a continuous route event and ordered marker-shot sequence", () => {
  const result = buildEnvironmentDriveSequence({
    scene, route, propId: "hero-car", cameraMarkers: markers,
  });
  assert.equal(result.events.length, 2);
  assert.equal(result.events[1].type, "environmentRoute");
  assert.equal(result.events[1].routeId, "mountain-road");
  assert.equal(result.events[1].propId, "hero-car");
  assert.deepEqual(result.cameraShots.map((shot) => shot.environmentMarkerId), [
    "opening", "tracking", "closing",
  ]);
  assert.deepEqual(result.cameraShots.map((shot) => [shot.start, shot.end]), [
    [0, 40 / 3], [40 / 3, 80 / 3], [80 / 3, 40],
  ]);
  assert.equal(result.cameraShots[0].transition, undefined);
  assert.deepEqual(result.cameraShots.slice(1).map((shot) => shot.transition.easing), [
    "smooth", "smooth",
  ]);
  assert.ok(result.cameraShots.slice(1).every((shot) => shot.transition.duration > 0));
});

test("replaces only the same vehicle's previous route event", () => {
  const draft = {
    ...scene,
    events: [
      ...scene.events,
      { time: 0, end: 8, type: "environmentRoute", routeId: "old", propId: "hero-car" },
      { time: 0, end: 8, type: "environmentRoute", routeId: "other", propId: "other-car" },
    ],
  };
  const result = buildEnvironmentDriveSequence({
    scene: draft, route, propId: "hero-car", cameraMarkers: markers,
  });
  assert.equal(result.events.filter((event) => event.type === "environmentRoute").length, 2);
  assert.ok(result.events.some((event) => event.propId === "other-car"));
});

test("rejects missing route, vehicle, markers, duration, and speed", () => {
  const base = { scene, route, propId: "hero-car", cameraMarkers: markers };
  for (const patch of [
    { route: null }, { propId: "" }, { cameraMarkers: [] },
    { duration: 0 }, { speed: 0 }, { speed: 101 },
  ]) assert.throws(() => buildEnvironmentDriveSequence({ ...base, ...patch }));
});
