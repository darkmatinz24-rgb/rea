const ACTION_TYPES = new Set(["pickup", "handoff", "drop", "throw", "impact"]);
const TARGET_TYPES = new Set(["actor", "prop"]);

/**
 * Validate authored prop-action cues. IDs are explicit so playback and seeking
 * never depend on viewport selection or scene traversal order.
 */
export function compareIds(a, b) {\n  return a < b ? -1 : a > b ? 1 : 0;\n}\n\nfunction validateObjectActionCues(cues, options = {}) {
  if (!Array.isArray(cues)) throw new Error("objectActionCues must be an array.");
  const duration = Number(options.duration ?? Infinity);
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
    const start = Number(cue.start);
    const end = Number(cue.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration)
      throw new Error("Object action cue " + id + " needs a valid interval within the scene.");
    if (typeof cue.propId !== "string" || !cue.propId.trim())
      throw new Error("Object action cue " + id + " needs an explicit propId.");
    if (propIds && !propIds.has(cue.propId))
      throw new Error("Object action cue " + id + " references an unknown prop ID.");
    if (typeof cue.actorId !== "string" || !actorIds.has(cue.actorId))
      throw new Error("Object action cue " + id + " references an unknown actor ID.");
    if (cue.action === "handoff") {
      if (typeof cue.toActorId !== "string" || !actorIds.has(cue.toActorId) || cue.toActorId === cue.actorId)
        throw new Error("Handoff cue " + id + " needs a different valid toActorId.");
    }
    if (cue.fallbackActorId !== undefined && !actorIds.has(cue.fallbackActorId))
      throw new Error("Object action cue " + id + " has an unknown fallbackActorId.");
    const priority = cue.priority === undefined ? 0 : Number(cue.priority);
    if (!Number.isInteger(priority) || priority < -100 || priority > 100)
      throw new Error("Object action cue " + id + " priority must be an integer from -100 to 100.");
    return { ...cue, id, start, end, priority };
  }).sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
}

/** Start-inclusive, end-exclusive deterministic cue resolution. */
export function resolveObjectActionCue(cues, time) {
  if (!Array.isArray(cues) || !Number.isFinite(time)) return null;
  return cues.filter((cue) => time >= cue.start && time < cue.end)
    .sort((a, b) => b.priority - a.priority || b.start - a.start || a.id.localeCompare(b.id))[0] || null;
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
