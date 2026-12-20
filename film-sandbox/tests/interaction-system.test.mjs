import test from "node:test";
import assert from "node:assert/strict";
import { validateInteractionEvents, resolveInteractionStates } from "../src/interaction-system.js";

const actors = ["actor-a", "actor-b"];
const base = { id: "pickup-1", action: "pickup", start: 1, end: 1.5, actorId: "actor-a", propId: "prop-1" };

test("validates, defaults and stably orders interaction events", () => {
  const result = validateInteractionEvents([
    { ...base, id: "z-event" },
    { ...base, id: "a-event", start: 0 },
  ], { duration: 10, actorIds: actors });
  assert.deepEqual(result.map((event) => event.id), ["a-event", "z-event"]);
  assert.equal(result[0].anchor, "rightHand");
  assert.equal(result[0].schemaVersion, 1);
});

test("rejects duplicate IDs, unknown actors, invalid handoffs and unbounded throws", () => {
  assert.throws(() => validateInteractionEvents([base, base], { actorIds: actors }));
  assert.throws(() => validateInteractionEvents([{ ...base, actorId: "missing" }], { actorIds: actors }));
  assert.throws(() => validateInteractionEvents([{ ...base, action: "handoff", toActorId: "actor-a" }], { actorIds: actors }));
  assert.throws(() => validateInteractionEvents([{ ...base, action: "throw", releaseVelocity: [100, 0, 0] }], { actorIds: actors }));
});

test("resolves pickup, handoff and release by scene time, independent of input order", () => {
  const events = validateInteractionEvents([
    { ...base, id: "release", action: "drop", start: 4, end: 4.1 },
    { ...base, id: "handoff", action: "handoff", start: 3, end: 3.2, toActorId: "actor-b" },
    { ...base, id: "pickup" },
  ], { duration: 8, actorIds: actors });
  assert.equal(resolveInteractionStates(events, 2).get("prop-1").ownerActorId, "actor-a");
  assert.equal(resolveInteractionStates(events, 3.5).get("prop-1").ownerActorId, "actor-b");
  assert.equal(resolveInteractionStates(events, 5).get("prop-1").status, "released");
});

test("ignores a handoff unless its declared actor currently owns the prop", () => {
  const events = validateInteractionEvents([
    { ...base, id: "pickup" },
    { ...base, id: "bad-handoff", action: "handoff", start: 2, end: 2.2, actorId: "actor-b", toActorId: "actor-a" },
  ], { duration: 8, actorIds: actors });
  assert.equal(resolveInteractionStates(events, 3).get("prop-1").ownerActorId, "actor-a");
});

import { evaluateInteractionContact } from "../src/interaction-system.js";

test("pickup requires actor-prop contact and a hand within reach", () => {
  assert.deepEqual(evaluateInteractionContact({
    action: "pickup", actorId: "actor-a",
    touchingActorIds: ["actor-a"], handDistance: 0.4,
  }), { allowed: true, reason: null });
  assert.equal(evaluateInteractionContact({
    action: "pickup", actorId: "actor-a",
    touchingActorIds: [], handDistance: 0.2,
  }).reason, "no-physical-contact");
  assert.equal(evaluateInteractionContact({
    action: "pickup", actorId: "actor-a",
    touchingActorIds: ["actor-a"], handDistance: 1.2,
  }).reason, "hand-out-of-reach");
});

test("handoff checks receiver contact and receiver hand reach", () => {
  assert.equal(evaluateInteractionContact({
    action: "handoff", actorId: "actor-a", receiverActorId: "actor-b",
    touchingActorIds: ["actor-a", "actor-b"], handDistance: 0.5,
  }).allowed, true);
  assert.equal(evaluateInteractionContact({
    action: "handoff", actorId: "actor-a", receiverActorId: "actor-b",
    touchingActorIds: ["actor-a"], handDistance: 0.5,
  }).reason, "no-physical-contact");
  assert.equal(evaluateInteractionContact({
    action: "handoff", actorId: "actor-a", receiverActorId: "actor-b",
    touchingActorIds: ["actor-b"], handDistance: 1,
  }).reason, "hand-out-of-reach");
});

test("drop and throw do not require a new contact gate", () => {
  assert.equal(evaluateInteractionContact({ action: "drop" }).allowed, true);
  assert.equal(evaluateInteractionContact({ action: "throw" }).allowed, true);
});
