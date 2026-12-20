/**
 * Versioned, deterministic actor/prop interaction events.
 * This module owns authored interaction semantics only; Rapier owns simulation.
 */
export const INTERACTION_SCHEMA_VERSION = 1;
export const INTERACTION_ACTIONS = Object.freeze(["pickup", "handoff", "drop", "throw"]);
const ANCHORS = new Set(["leftHand", "rightHand"]);
const MAX_RELEASE_SPEED = 20;

function compareIds(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function vector(value, label) {
  const source = Array.isArray(value)
    ? { x: value[0], y: value[1], z: value[2] }
    : value;
  if (!source || !["x", "y", "z"].every((key) => Number.isFinite(source[key])))
    throw new Error(label + " must contain finite x, y and z values.");
  const result = { x: source.x, y: source.y, z: source.z };
  if (Math.hypot(result.x, result.y, result.z) > MAX_RELEASE_SPEED)
    throw new Error(label + " magnitude cannot exceed " + MAX_RELEASE_SPEED + ".");
  return result;
}

/** Normalize and validate authored events without mutating the input scene. */
export function validateInteractionEvents(events, options = {}) {
  if (!Array.isArray(events)) throw new Error("interactionEvents must be an array.");
  const duration = options.duration ?? Infinity;
  if (typeof duration !== "number" || !(Number.isFinite(duration) || duration === Infinity) || duration <= 0)
    throw new Error("Interaction duration must be a positive number.");
  const actorIds = new Set(options.actorIds || []);
  const propIds = options.propIds ? new Set(options.propIds) : null;
  const seen = new Set();
  return events.map((event, index) => {
    if (!event || typeof event !== "object" || Array.isArray(event))
      throw new Error("Interaction event " + (index + 1) + " must be an object.");
    const id = typeof event.id === "string" ? event.id.trim() : "";
    if (!id) throw new Error("Interaction event " + (index + 1) + " needs a stable ID.");
    if (seen.has(id)) throw new Error("Duplicate interaction event ID: " + id);
    seen.add(id);
    if (!INTERACTION_ACTIONS.includes(event.action))
      throw new Error("Interaction event " + id + " has an unsupported action.");
    if (!Number.isFinite(event.start) || !Number.isFinite(event.end) ||
        event.start < 0 || event.end <= event.start || event.end > duration)
      throw new Error("Interaction event " + id + " needs valid start/end times within the scene.");
    if (typeof event.propId !== "string" || !event.propId.trim())
      throw new Error("Interaction event " + id + " needs an explicit propId.");
    if (propIds && !propIds.has(event.propId))
      throw new Error("Interaction event " + id + " references an unknown prop ID.");
    if (typeof event.actorId !== "string" || !actorIds.has(event.actorId))
      throw new Error("Interaction event " + id + " references an unknown actor ID.");
    if (event.action === "handoff") {
      if (typeof event.toActorId !== "string" || !actorIds.has(event.toActorId) || event.toActorId === event.actorId)
        throw new Error("Handoff event " + id + " needs a different valid toActorId.");
    } else if (event.toActorId !== undefined) {
      throw new Error("Only handoff events may define toActorId.");
    }
    const anchor = event.anchor ?? "rightHand";
    if (!ANCHORS.has(anchor)) throw new Error("Interaction event " + id + " has an unsupported hand anchor.");
    const releaseVelocity = event.action === "throw"
      ? vector(event.releaseVelocity ?? [0, 2, 4], "Interaction event " + id + " releaseVelocity")
      : { x: 0, y: 0, z: 0 };
    return { ...event, id, anchor, releaseVelocity, schemaVersion: INTERACTION_SCHEMA_VERSION };
  }).sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
}

/**
 * Check the physical prerequisites for an authored interaction. Contact is
 * supplied by Rapier actor-proxy/prop sensor overlaps; hand distance narrows
 * the broad actor-body overlap to a usable hand reach.
 */
export function evaluateInteractionContact({
  action,
  actorId,
  receiverActorId,
  touchingActorIds = [],
  handDistance,
  maxReach = 0.85,
}) {
  if (action !== "pickup" && action !== "handoff") return { allowed: true, reason: null };
  const targetActorId = action === "handoff" ? receiverActorId : actorId;
  if (!targetActorId) return { allowed: false, reason: "missing-receiver" };
  if (!touchingActorIds.includes(targetActorId))
    return { allowed: false, reason: "no-physical-contact" };
  if (!Number.isFinite(handDistance) || handDistance < 0 || handDistance > maxReach)
    return { allowed: false, reason: "hand-out-of-reach" };
  return { allowed: true, reason: null };
}

/**
 * Resolve the latest authored ownership transition per prop at arbitrary scene
 * time. The result is independent of frame rate and event array order.
 */
export function resolveInteractionStates(events, time) {
  if (!Array.isArray(events) || !Number.isFinite(time)) return new Map();
  const ordered = [...events].filter((event) => event.start <= time)
    .sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
  const states = new Map();
  for (const event of ordered) {
    if (event.action === "pickup") {
      states.set(event.propId, {
        status: "held", ownerActorId: event.actorId, sourceActorId: event.actorId,
        anchor: event.anchor, eventId: event.id, action: event.action,
      });
    } else if (event.action === "handoff") {
      const previous = states.get(event.propId);
      if (!previous || previous.status !== "held" || previous.ownerActorId !== event.actorId) continue;
      states.set(event.propId, {
        status: "held", ownerActorId: event.toActorId, sourceActorId: event.actorId,
        anchor: event.anchor, eventId: event.id, action: event.action,
      });
    } else {
      states.set(event.propId, {
        status: "released", ownerActorId: null, anchor: null,
        eventId: event.id, action: event.action,
        releaseVelocity: event.releaseVelocity || { x: 0, y: 0, z: 0 },
      });
    }
  }
  return states;
}
