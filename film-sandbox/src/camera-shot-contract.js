import { validateCameraTargetRef } from "./camera-target-resolver.js";
import { normalizeCameraTransition } from "./camera-transition.js";
import { normalizeCameraAuthorityPriorities } from "./camera-priority.js";

const EPSILON = 1e-4;

/**
 * Normalize authored camera shots without changing legacy shot fields.
 * Gaps are allowed and mean "hold the previous shot"; overlaps are rejected
 * because the runtime has one active shot at any timeline instant.
 */
export function validateCameraShots(shots, { duration, actorIds = [] } = {}) {
  if (!Array.isArray(shots) || !shots.length)
    throw new Error("Scene must contain at least one camera shot.");
  if (!Number.isFinite(duration) || duration < 1)
    throw new Error("Camera shots need a valid scene duration.");

  const knownActors = new Set(actorIds);
  const normalized = shots.map((shot, index) => {
    const label = "Camera shot " + (index + 1);
    if (!shot || typeof shot !== "object" || Array.isArray(shot))
      throw new Error(label + " must be an object.");

    // Accept numeric JSON values only. Empty strings and null must not silently
    // become time zero through Number() coercion.
    if (typeof shot.start !== "number" || !Number.isFinite(shot.start) ||
        typeof shot.end !== "number" || !Number.isFinite(shot.end))
      throw new Error(label + " needs numeric start and end times.");
    const start = shot.start, end = shot.end;
    if (start < 0 || end <= start || end > duration)
      throw new Error(label + " must have 0 ≤ start < end ≤ scene duration.");

    if (shot.target !== undefined && shot.target !== null) {
      if (typeof shot.target !== "string" || !shot.target.trim())
        throw new Error(label + " target must be a non-empty actor ID.");
      if (knownActors.size && !knownActors.has(shot.target))
        throw new Error(label + " references unknown actor ID: " + shot.target);
    }

    if (shot.transition !== undefined) {
      try {
        shot.transition = normalizeCameraTransition(shot.transition);
      } catch (error) {
        throw new Error(label + " " + error.message);
      }
    }

    if (shot.targetRef !== undefined && shot.targetRef !== null) {
      try {
        shot.targetRef = validateCameraTargetRef(shot.targetRef, { actorIds });
      } catch (error) {
        throw new Error(label + " " + error.message);
      }
    }

    if (shot.authorityPriorities !== undefined) {
      try {
        shot.authorityPriorities = normalizeCameraAuthorityPriorities(
          shot.authorityPriorities,
        );
      } catch (error) {
        throw new Error(label + " " + error.message);
      }
    }

    if (shot.id !== undefined &&
        (typeof shot.id !== "string" || !shot.id.trim()))
      throw new Error(label + " ID must be a non-empty string.");

    return { ...shot, start, end, __cameraShotOrder: index };
  }).sort((a, b) => a.start - b.start || a.__cameraShotOrder - b.__cameraShotOrder);

  for (let index = 1; index < normalized.length; index++) {
    const previous = normalized[index - 1], current = normalized[index];
    if (current.start < previous.end - EPSILON)
      throw new Error(
        "Camera shots " + (index) + " and " + (index + 1) +
        " overlap; adjust their ranges so only one shot is active at a time.",
      );
  }

  return normalized.map(({ __cameraShotOrder, ...shot }) => shot);
}

/**
 * Resolve a shot at arbitrary timeline time. In a gap, hold the most recently
 * started shot; before the first shot, use the first authored shot. This makes
 * scrubbing and playback independent of previously visited frames.
 */
export function resolveCameraShot(shots, time, fallback = {}) {
  if (!Array.isArray(shots) || !shots.length) return fallback;
  const t = Number.isFinite(time) ? time : 0;
  let previous = null;
  for (const shot of shots) {
    if (t >= shot.start && t < shot.end) return shot;
    if (shot.start <= t) previous = shot;
    else break;
  }
  return previous || shots[0] || fallback;
}
