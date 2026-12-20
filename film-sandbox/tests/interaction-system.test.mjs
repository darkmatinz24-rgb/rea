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
