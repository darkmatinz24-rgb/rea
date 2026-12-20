const TYPES = new Set(["actor", "rigAnchor", "prop", "group", "point"]);
const ANCHORS = new Set(["body", "head", "face", "eyes"]);

function fail(message) {
  throw new Error("Camera target " + message);
}

/** Normalize a target reference while preserving legacy cameraShot.target fields. */
export function validateCameraTargetRef(value, options = {}) {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("reference must be an object.");
  if (!TYPES.has(value.type)) fail("reference has an unsupported type.");
  const actorIds = new Set(options.actorIds || []);
  const propIds = options.propIds ? new Set(options.propIds) : null;
  const normalized = { type: value.type, required: value.required !== false };
  if (value.type === "actor" || value.type === "rigAnchor") {
    if (typeof value.id !== "string" || !value.id.trim())
      fail(value.type + " reference needs an actor ID.");
    if (actorIds.size && !actorIds.has(value.id))
      fail("references unknown actor ID: " + value.id);
    normalized.id = value.id;
    normalized.anchor = value.type === "rigAnchor" ? (value.anchor || "head") : "body";
    if (!ANCHORS.has(normalized.anchor)) fail("has an unsupported rig anchor.");
  } else if (value.type === "prop") {
    if (typeof value.id !== "string" || !value.id.trim())
      fail("prop reference needs a prop ID.");
    if (propIds && !propIds.has(value.id))
      fail("references unknown prop ID: " + value.id);
    normalized.id = value.id;
  } else if (value.type === "group") {
    if (!Array.isArray(value.actorIds) || value.actorIds.length < 2)
      fail("group reference needs at least two actor IDs.");
    const ids = value.actorIds.map((id) => {
      if (typeof id !== "string" || !id.trim() || (actorIds.size && !actorIds.has(id)))
        fail("group reference contains an unknown actor ID.");
      return id;
    });
    if (new Set(ids).size !== ids.length) fail("group reference contains duplicate actor IDs.");
    normalized.actorIds = ids;
  } else {
    if (!Array.isArray(value.position) || value.position.length !== 3 ||
        !value.position.every(Number.isFinite))
      fail("point reference needs three finite world-space coordinates.");
    normalized.position = value.position.slice();
  }
  if (value.fallback !== undefined) {
    normalized.fallback = validateCameraTargetRef(value.fallback, options);
    if (!normalized.fallback) fail("fallback cannot be null.");
  }
  return normalized;
}

/**
 * Resolve a normalized descriptor through runtime adapters. The resolver is
 * deliberately independent of Three.js and never consults editor selection.
 */
export function resolveCameraTargetRef(descriptor, adapters) {
  if (!descriptor) return { available: false, reason: "No target reference." };
  let result = null;
  if (descriptor.type === "point") {
    result = { type: "point", id: null, point: descriptor.position.slice() };
  } else if (descriptor.type === "group") {
    const frames = descriptor.actorIds.map((id) => adapters.actorFrame(id)).filter(Boolean);
    if (frames.length === descriptor.actorIds.length) {
      const point = [0, 0, 0];
      for (const frame of frames)
        for (let axis = 0; axis < 3; axis++) point[axis] += frame[axis] / frames.length;
      result = { type: "group", id: descriptor.actorIds.slice(), point };
    }
  } else if (descriptor.type === "prop") {
    const point = adapters.propPoint(descriptor.id);
    if (point) result = { type: "prop", id: descriptor.id, point };
  } else {
    const point = adapters.actorAnchor(descriptor.id, descriptor.anchor);
    if (point) result = {
      type: descriptor.type,
      id: descriptor.id,
      anchor: descriptor.anchor || "body",
      point,
    };
  }
  if (result) return { ...result, available: true, fallback: false };
  if (descriptor.fallback) {
    const fallback = resolveCameraTargetRef(descriptor.fallback, adapters);
    if (fallback.available) return { ...fallback, fallback: true };
  }
  return {
    available: false,
    required: descriptor.required !== false,
    reason: "The declared " + descriptor.type + " target is unavailable.",
  };
}
