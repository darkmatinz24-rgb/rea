function boundedNumber(value, fallback, min, max, label) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(label + " must be a finite number between " + min + " and " + max + ".");
  return value;
}

export function validatePredictiveMotionConfig(config) {
  if (config === undefined || config === null || config === false) return null;
  if (config === true) return { enabled: true, horizon: 0.3, strength: 0.65, maxSpeed: 12, maxAcceleration: 32 };
  if (typeof config !== "object" || Array.isArray(config))
    throw new Error("predictiveMotion must be a boolean or configuration object.");
  if (config.enabled !== undefined && typeof config.enabled !== "boolean")
    throw new Error("predictiveMotion enabled must be true or false.");
  const horizon = boundedNumber(config.horizon, 0.3, 0.05, 0.75, "predictiveMotion horizon");
  const strength = boundedNumber(config.strength, 0.65, 0, 1, "predictiveMotion strength");
  const maxSpeed = boundedNumber(config.maxSpeed, 12, 0.5, 30, "predictiveMotion maxSpeed");
  const maxAcceleration = boundedNumber(config.maxAcceleration, 32, 1, 100, "predictiveMotion maxAcceleration");
  return {
    enabled: config.enabled !== false,
    horizon,
    strength,
    maxSpeed,
    maxAcceleration,
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Short-horizon, deterministic velocity prediction for a stable scene target.
 * The tracker stores only the previous sample and filtered velocity per target.
 * Timestamp gaps, reverse motion, teleports and discontinuities reset or suppress
 * lead rather than allowing stale velocity to steer the camera.
 */
export function createPredictiveMotionTracker() {
  let history = new WeakMap();

  function reset(target) {
    if (target && (typeof target === "object" || typeof target === "function"))
      history.delete(target);
    else
      history = new WeakMap();
  }

  function sample(target, position, timestamp, options = {}) {
    if (!target || (typeof target !== "object" && typeof target !== "function"))
      throw new Error("Predictive tracking needs a stable target object.");
    const current = { x: position?.x, y: position?.y, z: position?.z };
    if (![current.x, current.y, current.z, timestamp].every(
      (value) => typeof value === "number" && Number.isFinite(value),
    ))
      throw new Error("Predictive tracking samples need finite numeric positions and timestamp.");
    const horizon = boundedNumber(options.horizon, 0.3, 0, 0.75, "Predictive sample horizon");
    const strength = boundedNumber(options.strength, 0.65, 0, 1, "Predictive sample strength");
    const maxSpeed = boundedNumber(options.maxSpeed, 12, 0.5, 30, "Predictive sample maxSpeed");
    const maxAcceleration = boundedNumber(options.maxAcceleration, 32, 1, 100, "Predictive sample maxAcceleration");
    const maxGap = 0.5;
    const maxTeleport = 6;
    const previous = history.get(target);
    if (!previous) {
      history.set(target, { position: current, timestamp, velocity: { x: 0, y: 0, z: 0 }, samples: 1 });
      return { ...current, confidence: 0, speed: 0, predicted: false };
    }

    const elapsed = (timestamp - previous.timestamp) / 1000;
    const dx = current.x - previous.position.x;
    const dy = current.y - previous.position.y;
    const dz = current.z - previous.position.z;
    const distance = Math.hypot(dx, dy, dz);
    if (elapsed <= 0 || elapsed > maxGap || distance > maxTeleport) {
      history.set(target, { position: current, timestamp, velocity: { x: 0, y: 0, z: 0 }, samples: 1 });
      return { ...current, confidence: 0, speed: 0, predicted: false, reset: true };
    }

    const raw = { x: dx / elapsed, y: dy / elapsed, z: dz / elapsed };
    const rawSpeed = Math.hypot(raw.x, raw.y, raw.z);
    if (rawSpeed > maxSpeed) {
      const scale = maxSpeed / rawSpeed;
      raw.x *= scale;
      raw.y *= scale;
      raw.z *= scale;
    }
    const priorVelocity = previous.velocity;
    const reversal = priorVelocity.x * raw.x + priorVelocity.y * raw.y + priorVelocity.z * raw.z < 0;
    const desired = reversal ? { x: 0, y: 0, z: 0 } : raw;
    const delta = {
      x: desired.x - priorVelocity.x,
      y: desired.y - priorVelocity.y,
      z: desired.z - priorVelocity.z,
    };
    const deltaLength = Math.hypot(delta.x, delta.y, delta.z);
    const maxDelta = maxAcceleration * elapsed;
    const alpha = deltaLength > maxDelta && deltaLength > 0 ? maxDelta / deltaLength : 1;
    const velocity = {
      x: priorVelocity.x + delta.x * alpha,
      y: priorVelocity.y + delta.y * alpha,
      z: priorVelocity.z + delta.z * alpha,
    };
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const samples = Math.min(4, previous.samples + 1);
    const confidence = samples < 2 ? 0 : clamp((1 - elapsed / maxGap) * (reversal ? 0.2 : 1), 0, 1);
    const lead = confidence >= 0.35 ? horizon * strength * confidence : 0;
    const result = {
      x: current.x + velocity.x * lead,
      y: current.y + velocity.y * lead,
      z: current.z + velocity.z * lead,
      confidence,
      speed,
      predicted: lead > 0.001 && speed > 0.15,
    };
    history.set(target, { position: current, timestamp, velocity, samples });
    return result;
  }

  return { sample, reset };
}
