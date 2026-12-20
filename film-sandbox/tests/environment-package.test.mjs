import test from "node:test";
import assert from "node:assert/strict";
import { validateEnvironmentManifest, cloneEnvironmentMetadata } from "../src/environment-package.js";

const fixture = {
  packageVersion: 1, packageId: "mountain-highway-01", name: "Mountain Highway", kind: "directed",
  createdAt: "2026-12-20T16:00:00.000Z",
  coordinateSystem: { handedness: "right", upAxis: "Y", linearUnit: "meter" },
  geometry: { fileName: "mountain-highway.glb", format: "glb", mimeType: "model/gltf-binary", byteLength: 4096 },
  routes: [{ id: "drive", name: "Main drive", purpose: "vehicle", loop: false, points: [{x:0,y:0,z:0},{x:0,y:0,z:-100}] }],
  cameraMarkers: [{ id: "wide", name: "Opening wide", position: {x:1,y:2,z:3}, rotation: {x:0,y:0,z:0,w:1}, lensMm: 28, shotType: "wide" }],
  tags: ["highway", "mountain"]
};
test("validates the camera-ready package manifest", () => assert.equal(validateEnvironmentManifest(fixture), fixture));
test("copies route and camera metadata without aliasing source arrays", () => {
  const copy = cloneEnvironmentMetadata(fixture); copy.routes[0].points[0].x = 99;
  assert.equal(fixture.routes[0].points[0].x, 0); assert.equal(copy.cameraMarkers[0].shotType, "wide");
});
test("rejects unsafe geometry paths and wrong coordinate systems", () => {
  assert.throws(() => validateEnvironmentManifest({ ...fixture, geometry: { ...fixture.geometry, fileName: "../bad.glb" } }), /geometry descriptor/);
  assert.throws(() => validateEnvironmentManifest({ ...fixture, coordinateSystem: { ...fixture.coordinateSystem, upAxis: "Z" } }), /right-handed/);
});
test("rejects malformed routes and non-normalized camera rotations", () => {
  assert.throws(() => validateEnvironmentManifest({ ...fixture, routes: [{ ...fixture.routes[0], points: [{x:0,y:0,z:0}] }] }), /route metadata/);
  assert.throws(() => validateEnvironmentManifest({ ...fixture, cameraMarkers: [{ ...fixture.cameraMarkers[0], rotation: {x:0,y:0,z:0,w:0} }] }), /camera marker/);
});