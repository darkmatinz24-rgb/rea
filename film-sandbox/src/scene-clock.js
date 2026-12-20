/**
 * Convert render-frame time into canonical scene-time progression.
 * Physics and timeline playback consume this same delta; paused timelines
 * produce no simulation time regardless of render-frame activity.
 */
export function getSceneTimeDelta(elapsed, playing, timeScale = 1) {
  if (!Number.isFinite(elapsed) || elapsed < 0)
    throw new RangeError("Elapsed frame time must be finite and non-negative.");
  if (!Number.isFinite(timeScale) || timeScale < 0)
    throw new RangeError("Scene time scale must be finite and non-negative.");
  return playing ? elapsed * timeScale : 0;
}
