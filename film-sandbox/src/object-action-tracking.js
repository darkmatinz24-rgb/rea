const ACTION_TYPES = new Set(["pickup", "handoff", "drop", "throw", "impact"]);

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function boundedNumber(value, fallback, min, max, label) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(label + " must be a number from " + min + " to " + max + ".");
  return value;
}

/**
 * Validate authored prop-action cues. IDs are explicit so playback and seeking
 * never depend on viewport selection or scene traversal order.
 */
export function validateObjectActionCues(cues, options = {}) {
  if (!Array.isArray(cues)) throw new Error("objectActionCues must be an array.");
  const duration = options.duration ?? Infinity;
  if (typeof duration !== "number" || !(Number.isFinite(duration) || duration === Infinity) || duration <= 0)
    throw new Error("Object action cue duration must be a positive number.");
  const actorIds = new Set(options.actorIds || []);
  const propIds = options.propIds ? new Set(options.propIds) : null;
  const seen = new Set();
  return cues.map((cue, index) => {
    if (!cue || typeof cue !== "object" || Array.isArray(cue))
      throw new Error("Object action cue " + (index + 1) + " must be an object.");
    const id = typeof cue.id === "string" ? cue.id.trim() : "";
    if (!id) throw new Error("Object action cue " + (index + 1) + " needs a stable ID.");
    if (seen.has(id)) throw new Error("Duplicate object action cue ID: " + id);
    seen.add(id);
    if (!ACTION_TYPES.has(cue.action))
      throw new Error("Object action cue " + id + " has an unsupported action.");
    if (typeof cue.start !== "number" || !Number.isFinite(cue.start) ||
        typeof cue.end !== "number" || !Number.isFinite(cue.end) ||
        cue.start < 0 || cue.end <= cue.start || cue.end > duration)
      throw new Error("Object action cue " + id + " needs numeric start/end values within the scene.");
    if (typeof cue.propId !== "string" || !cue.propId.trim())
      throw new Error("Object action cue " + id + " needs an explicit propId.");
    if (propIds && !propIds.has(cue.propId))
      throw new Error("Object action cue " + id + " references an unknown prop ID.");
    if (typeof cue.actorId !== "string" || !actorIds.has(cue.actorId))
      throw new Error("Object action cue " + id + " references an unknown actor ID.");
    if (cue.action === "handoff") {
      if (typeof cue.toActorId !== "string" || !actorIds.has(cue.toActorId) || cue.toActorId === cue.actorId)
        throw new Error("Handoff cue " + id + " needs a different valid toActorId.");
    } else if (cue.toActorId !== undefined) {
      throw new Error("Only handoff cues may define toActorId.");
    }
    if (cue.fallbackActorId !== undefined &&
        (typeof cue.fallbackActorId !== "string" || !actorIds.has(cue.fallbackActorId)))
      throw new Error("Object action cue " + id + " has an unknown fallbackActorId.");
    const priority = boundedNumber(cue.priority, 0, -100, 100, "Object action cue priority");
    if (!Number.isInteger(priority))
      throw new Error("Object action cue priority must be an integer from -100 to 100.");
    const margin = boundedNumber(cue.margin, 1.2, 1.05, 2.5, "Object action cue margin");
    const minDistance = boundedNumber(cue.minDistance, 2.5, 1, 30, "Object action cue minDistance");
    const maxDistance = boundedNumber(cue.maxDistance, 24, 2, 60, "Object action cue maxDistance");
    const smoothing = boundedNumber(cue.smoothing, 5, 0.5, 20, "Object action cue smoothing");
    if (maxDistance < minDistance)
      throw new Error("Object action cue maxDistance must be at least minDistance.");
    return { ...cue, id, priority, margin, minDistance, maxDistance, smoothing };
  }).sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
}

/** Start-inclusive, end-exclusive deterministic cue resolution. */
export function resolveObjectActionCue(cues, time) {
  if (!Array.isArray(cues) || !Number.isFinite(time)) return null;
  return cues.filter((cue) => time >= cue.start && time < cue.end)
    .sort((a, b) => b.priority - a.priority || b.start - a.start || compareIds(a.id, b.id))[0] || null;
}

/** Validate a per-shot prop target while preserving its bounded framing controls. */
export function validateObjectTargetDescriptor(target, actorIds = []) {
  if (!target || typeof target !== "object" || Array.isArray(target) ||
      typeof target.id !== "string" || !target.id.trim())
    throw new Error("objectTarget needs a prop ID.");
  if (target.fallbackActorId !== undefined &&
      (typeof target.fallbackActorId !== "string" || !actorIds.includes(target.fallbackActorId)))
    throw new Error("objectTarget has an unknown fallback actor.");
  const margin = boundedNumber(target.margin, 1.2, 1.05, 2.5, "Object target margin");
  const minDistance = boundedNumber(target.minDistance, 2.5, 1, 30, "Object target minDistance");
  const maxDistance = boundedNumber(target.maxDistance, 24, 2, 60, "Object target maxDistance");
  const smoothing = boundedNumber(target.smoothing, 5, 0.5, 20, "Object target smoothing");
  if (maxDistance < minDistance)
    throw new Error("Object target maxDistance must be at least minDistance.");
  return { id: target.id, margin, minDistance, maxDistance, smoothing,
    ...(target.fallbackActorId ? { fallbackActorId: target.fallbackActorId } : {}) };
}

/**
 * Resolve the camera's intended subject without consulting editor selection.
 * A missing prop can fall back only to the cue/target's explicitly authored actor.
 */
export function resolveObjectTrackingTarget(descriptor, cue, availability = {}) {
  const propId = cue?.propId || descriptor?.id;
  const fallbackActorId = cue?.fallbackActorId || descriptor?.fallbackActorId ||
    (cue?.action === "handoff" ? cue.toActorId : cue?.actorId);
  if (propId && availability.props?.has(propId))
    return { type: "prop", id: propId, fallback: false };
  if (fallbackActorId && availability.actors?.has(fallbackActorId))
    return { type: "actor", id: fallbackActorId, fallback: true };
  return null;
}
