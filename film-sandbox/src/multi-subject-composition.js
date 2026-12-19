const LIMITS = {
  margin: [1.05, 2.5],
  spacing: [0, 5],
  minDistance: [1, 30],
  maxDistance: [1, 60],
  smoothing: [1, 12],
};

function fail(message) {
  throw new Error("Multi-subject tracking " + message);
}

export function validateMultiSubjectTracking(config, actorIds) {
  if (!config || typeof config !== "object" || Array.isArray(config))
    fail("must be a configuration object.");
  if (config.enabled !== undefined && typeof config.enabled !== "boolean")
    fail("enabled must be true or false.");
  if (config.enabled === false) return { ...config, enabled: false };
  if (
    !Array.isArray(config.subjects) ||
    config.subjects.length < 2 ||
    config.subjects.length > 8
  )
    fail("requires between 2 and 8 explicitly declared subjects.");

  const known = new Set(actorIds || []);
  const seen = new Set();
  const subjects = config.subjects.map((subject, index) => {
    if (!subject || typeof subject !== "object" || Array.isArray(subject))
      fail("subject " + (index + 1) + " must be an object.");

    const actorId =
      typeof subject.actorId === "string" ? subject.actorId.trim() : "";
    if (!actorId || !known.has(actorId))
      fail("subject " + (index + 1) + " references an unknown actor ID.");
    if (seen.has(actorId)) fail('contains duplicate actor "' + actorId + '".');
    seen.add(actorId);

    const required = subject.required === undefined ? true : subject.required;
    const priority = subject.priority === undefined ? 0 : subject.priority;
    if (typeof required !== "boolean")
      fail("subject required must be true or false.");
    if (!Number.isInteger(priority) || priority < 0 || priority > 100)
      fail("subject priority must be an integer from 0 to 100.");
    return { actorId, required, priority };
  });

  const result = { ...config, enabled: true, subjects };
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    if (result[key] === undefined) continue;
    if (!Number.isFinite(result[key]) || result[key] < min || result[key] > max)
      fail(key + " must be between " + min + " and " + max + ".");
  }

  const minDistance = result.minDistance ?? 2.5;
  const maxDistance = result.maxDistance ?? 24;
  if (maxDistance < minDistance)
    fail("maxDistance must be at least minDistance.");

  return {
    margin: 1.2,
    spacing: 0.35,
    minDistance: 2.5,
    maxDistance: 24,
    smoothing: 5,
    ...result,
  };
}

// Build a deterministic enclosing sphere from the union of subject spheres.
// The AABB midpoint avoids the center-of-mass drift that can pull a group
// composition toward a cluster when one subject is far from the others.
export function solveMultiSubjectComposition(subjects, config = {}) {
  if (!Array.isArray(subjects))
    throw new TypeError("Subjects must be an array.");

  const available = subjects
    .filter(
      (item) =>
        item &&
        typeof item.actorId === "string" &&
        item.center &&
        [item.center.x, item.center.y, item.center.z, item.radius].every(
          Number.isFinite,
        ) &&
        item.radius >= 0,
    )
    .slice()
    .sort(
      (a, b) =>
        (b.priority || 0) - (a.priority || 0) ||
        (a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : 0),
    );
  if (!available.length) return null;

  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const item of available) {
    min.x = Math.min(min.x, item.center.x - item.radius);
    min.y = Math.min(min.y, item.center.y - item.radius);
    min.z = Math.min(min.z, item.center.z - item.radius);
    max.x = Math.max(max.x, item.center.x + item.radius);
    max.y = Math.max(max.y, item.center.y + item.radius);
    max.z = Math.max(max.z, item.center.z + item.radius);
  }

  const center = {
    x: (min.x + max.x) * 0.5,
    y: (min.y + max.y) * 0.5,
    z: (min.z + max.z) * 0.5,
  };
  let radius = 0;
  for (const item of available) {
    const dx = item.center.x - center.x;
    const dy = item.center.y - center.y;
    const dz = item.center.z - center.z;
    radius = Math.max(radius, Math.hypot(dx, dy, dz) + item.radius);
  }
  radius += Math.max(0, Number(config.spacing) || 0);

  const availableIds = new Set(available.map((item) => item.actorId));
  const missingRequiredIds = (config.subjects || [])
    .filter((item) => item.required !== false && !availableIds.has(item.actorId))
    .map((item) => item.actorId);
  const missingOptionalIds = (config.subjects || [])
    .filter((item) => item.required === false && !availableIds.has(item.actorId))
    .map((item) => item.actorId);

  return {
    center,
    radius,
    bounds: { min, max },
    subjectIds: available.map((item) => item.actorId),
    primarySubjectId: available[0].actorId,
    missingRequiredIds,
    missingOptionalIds,
  };
}
