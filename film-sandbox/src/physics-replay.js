export const PHYSICS_REPLAY_STEP = 1 / 60;
export const MAX_PHYSICS_REPLAY_STEPS = 36_000;

/**
 * Convert canonical scene time into a bounded number of deterministic Rapier
 * fixed steps. Fractional remainder is intentionally left below one step.
 */
export function getPhysicsReplayStepCount(
  targetTime,
  fixedStep = PHYSICS_REPLAY_STEP,
  maxSteps = MAX_PHYSICS_REPLAY_STEPS,
) {
  if (!Number.isFinite(targetTime) || targetTime < 0)
    throw new RangeError("Physics replay target time must be finite and non-negative.");
  if (!Number.isFinite(fixedStep) || fixedStep <= 0)
    throw new RangeError("Physics replay fixed step must be finite and positive.");
  if (!Number.isInteger(maxSteps) || maxSteps < 0)
    throw new RangeError("Physics replay step limit must be a non-negative integer.");
  const steps = Math.floor((targetTime + fixedStep * 1e-9) / fixedStep);
  if (steps > maxSteps)
    throw new RangeError("Physics replay exceeds the configured step limit.");
  return steps;
}
