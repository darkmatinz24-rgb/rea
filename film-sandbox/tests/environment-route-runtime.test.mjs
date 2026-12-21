import test from "node:test";
import assert from "node:assert/strict";
import { sampleEnvironmentRoute, validateEnvironmentRouteEvent } from "../src/environment-route-runtime.js";
const route = { loop:false, points:[{x:0,y:0,z:0},{x:0,y:0,z:10},{x:10,y:0,z:10}] };
test("validates route playback events", () => {
  assert.equal(validateEnvironmentRouteEvent({type:"environmentRoute",time:2,end:12,routeId:"road",propId:"car",speed:8}).speed, 8);
  assert.throws(() => validateEnvironmentRouteEvent({type:"environmentRoute",time:2,end:2,routeId:"road",propId:"car",speed:8}));
  assert.throws(() => validateEnvironmentRouteEvent({type:"environmentRoute",time:2,end:12,routeId:"road",propId:"car",speed:0}));
});
test("samples by travelled distance and returns tangent", () => {
  const sample=sampleEnvironmentRoute(route,1.25,8); assert.deepEqual(sample.position,[0,0,10]); assert.deepEqual(sample.tangent,[1,0,0]); assert.equal(sample.progress,0.5);
});
test("clamps and loops routes", () => {
  const end=sampleEnvironmentRoute(route,20,2); assert.deepEqual(end.position,[10,0,10]); assert.equal(end.complete,true);
  const looped=sampleEnvironmentRoute(route,10,2,true); assert.deepEqual(looped.position,[0,0,0]); assert.equal(looped.complete,false);
});
test("rejects malformed route geometry", () => {
  assert.equal(sampleEnvironmentRoute({points:[{x:0,y:0,z:0}]},1,1),null);
  assert.equal(sampleEnvironmentRoute({points:[{x:0,y:0,z:0},{x:NaN,y:0,z:0}]},1,1),null);
});