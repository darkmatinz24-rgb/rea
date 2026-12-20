const EASINGS = {
  linear: (value) => value,
  smooth: (value) => value * value * (3 - 2 * value),
  easeIn: (value) => value * value,
  easeOut: (value) => 1 - (1 - value) * (1 - value),
};

export function normalizeCameraTransition(value) {
  if (value == null) return { duration: 0, easing: "linear" };
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Camera transition must be an object.");
  const duration = value.duration ?? 0;
  const easing = value.easing ?? "smooth";
  if (!Number.isFinite(duration) || duration < 0 || duration > 30)
    throw new Error("Camera transition duration must be between 0 and 30 seconds.");
  if (!Object.hasOwn(EASINGS, easing))
    throw new Error("Camera transition easing is not supported.");
  return { duration, easing };
}

/** Deterministic timeline-time sample; seeking never depends on prior frames. */
export function sampleCameraTransition(from, to, elapsed, transition) {
  const config = normalizeCameraTransition(transition);
  const raw = config.duration <= 0
    ? 1
    : Math.max(0, Math.min(1, elapsed / config.duration));
  const progress = EASINGS[config.easing](raw);
  const mix = (a, b) => a.map((value, index) =>
    value + (b[index] - value) * progress);
  return {
    position: mix(from.position, to.position),
    target: mix(from.target, to.target),
    fov: from.fov + (to.fov - from.fov) * progress,
    roll: (from.roll ?? 0) + ((to.roll ?? 0) - (from.roll ?? 0)) * progress,
    progress: raw,
    complete: raw >= 1,
  };
}
