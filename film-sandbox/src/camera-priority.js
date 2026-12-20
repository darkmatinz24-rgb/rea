const DEFAULT_PRIORITIES = Object.freeze({
  dialogue: 500,
  objectAction: 400,
  multiSubject: 300,
  targetRef: 250,
  smartTracking: 200,
  scriptedShot: 100,
});

export function normalizeCameraAuthorityPriorities(value) {
  if (value == null) return { ...DEFAULT_PRIORITIES };
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Camera authority priorities must be an object.");
  const normalized = { ...DEFAULT_PRIORITIES };
  for (const [id, priority] of Object.entries(value)) {
    if (!Object.hasOwn(DEFAULT_PRIORITIES, id))
      throw new Error("Unknown camera authority priority: " + id);
    if (!Number.isFinite(priority) || priority < -1000 || priority > 1000)
      throw new Error("Camera authority priority for " + id + " must be between -1000 and 1000.");
    normalized[id] = priority;
  }
  return normalized;
}

export function rankCameraAuthorities(candidates, priorities = DEFAULT_PRIORITIES) {
  return candidates
    .filter((candidate) => candidate && candidate.enabled)
    .map((candidate, index) => ({
      ...candidate,
      priority: Number.isFinite(candidate.priority)
        ? candidate.priority
        : priorities[candidate.id] ?? 0,
      order: index,
    }))
    .sort((a, b) => b.priority - a.priority || a.order - b.order);
}

export function selectCameraAuthority(candidates, priorities = DEFAULT_PRIORITIES) {
  return rankCameraAuthorities(candidates, priorities)[0] || null;
}
